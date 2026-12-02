import { useState } from 'react';
import { useStore } from '@nanostores/react';
import {
  Check,
  ClipboardList,
  FileSignature,
  ListChecks,
  Megaphone,
  Printer,
} from 'lucide-react';
import DateField from '../../ui/react/DateField';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { RxStatusPill } from '../../ui/react/StatusPill';
import {
  $catalog,
  $prescriptions,
  $stock,
  setActiveCall,
  toggleRxCheck,
  updatePrescription,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { CLINIC, STOCK_THRESHOLD, etiketOf } from '../../../stores/seed';
import { formatClock, formatIDR } from '../../../lib/format';
import { announceCall, announceCallMany } from '../../../lib/announce';
import { escapeHtml, printReceipt } from '../../../lib/print';

/** Sticker obat ukuran label kecil (60 × 40 mm), satu label per obat. */
const stickerStyles = `
@page { size: 60mm 40mm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; }
body { font-family: "Segoe UI", system-ui, -apple-system, sans-serif; }
.sticker {
  width: 60mm; height: 40mm; padding: 3.2mm 3.5mm; overflow: hidden;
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
  const catalog = useStore($catalog);
  const priceOf = (name: string) => catalog.find((drug) => drug.name === name)?.price ?? 0;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [lastCall, setLastCall] = useState<{ at: string; patients: { code: string; name: string }[] } | null>(
    null,
  );

  const stockOf = (name: string) => stock.find((item) => item.name === name);

  const selected = prescriptions.find((item) => item.id === selectedId) ?? prescriptions[0] ?? null;
  const checkedCount = selected
    ? selected.items.filter((item) => (selected.checked ?? []).includes(item.name)).length
    : 0;
  const readyPrescriptions = prescriptions.filter((rx) => rx.status === 'Ready for Pickup');
  const readyIds = readyPrescriptions.map((rx) => rx.id);
  const pickedReady = prescriptions.filter(
    (rx) => picked.includes(rx.id) && rx.status === 'Ready for Pickup',
  );
  const allPicked = readyIds.length > 0 && pickedReady.length === readyIds.length;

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
    // Popup ditutup sendiri begitu dialog print selesai/dibatalkan.
    win.onafterprint = () => win.close();
    win.setTimeout(() => win.print(), 300);
  };

  /** Centang sediaan; centang terakhir otomatis menandai resep siap diambil. */
  const toggleItem = (itemName: string) => {
    if (!selected) return;
    const wasChecked = (selected.checked ?? []).includes(itemName);
    toggleRxCheck(selected.id, itemName);
    if (!wasChecked && checkedCount + 1 >= selected.items.length) {
      pushToast(`${selected.id} siap · kasir dinotifikasi.`);
    }
  };

  const togglePick = (id: string) => {
    setPicked((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const togglePickAll = () => {
    setPicked(allPicked ? [] : readyIds);
  };

  /** Satu panggilan untuk semua resep yang dipilih; status tetap Ready for Pickup. */
  const callPicked = () => {
    if (pickedReady.length === 0) return;
    const calledAt = formatClock(new Date());
    const patients = pickedReady.map((rx) => ({ code: rx.code, name: rx.patient }));
    setActiveCall({
      code: pickedReady[0].code,
      codes: pickedReady.map((rx) => rx.code),
      patients,
      name: pickedReady[0].patient,
      point: 'apoteker',
    });
    pickedReady.forEach((rx) => updatePrescription(rx.id, { calledAt }));
    // Bunyikan panggilan dari tab ini, tidak menunggu layar Panggilan dibuka.
    if (pickedReady.length > 1) announceCallMany('apoteker', pickedReady.map((rx) => rx.code));
    else announceCall('apoteker', pickedReady[0].code);
    setLastCall({ at: calledAt, patients });
    pushToast(
      pickedReady.length > 1
        ? `${pickedReady.length} pasien dipanggil sekaligus ke Apotek.`
        : `${pickedReady[0].code} dipanggil ke Apotek.`,
    );
    setPicked([]);
  };

  const callOne = () => {
    if (!selected) return;
    const calledAt = formatClock(new Date());
    setActiveCall({
      code: selected.code,
      codes: [selected.code],
      patients: [{ code: selected.code, name: selected.patient }],
      name: selected.patient,
      point: 'apoteker',
    });
    updatePrescription(selected.id, { calledAt });
    announceCall('apoteker', selected.code);
    setLastCall({ at: calledAt, patients: [{ code: selected.code, name: selected.patient }] });
    pushToast(`${selected.code} dipanggil ke Apotek.`);
  };

  /** Surat persetujuan penggunaan obat, ditandatangani pasien & apoteker. */
  const printConsent = () => {
    if (!selected) return;
    const today = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    const drugs = selected.items
      .map(
        (item, index) => `
        <div class="obat">
          <p class="obat-name">${index + 1}. ${escapeHtml(item.name)} · ${escapeHtml(String(item.qty))} ${escapeHtml(stockOf(item.name)?.unit ?? 'unit')}</p>
          <p class="obat-line">${escapeHtml(etiketOf(item.route))} · ${escapeHtml(item.dosage)}</p>
          <p class="obat-line">${escapeHtml(item.application)}</p>
        </div>`,
      )
      .join('');

    const body = `
      <p class="clinic center">${escapeHtml(CLINIC.name)}</p>
      <p class="sub center">${escapeHtml(CLINIC.address)}</p>
      <p class="title center">Surat Persetujuan Penggunaan Obat</p>
      <p class="sub center mono">${escapeHtml(selected.id)} · ${escapeHtml(today)}</p>
      <div class="rule"></div>
      <div class="row"><span class="label">Pasien</span><span class="value">${escapeHtml(selected.patient)}</span></div>
      <div class="row"><span class="label">Kode antrean</span><span class="value mono">${escapeHtml(selected.code)}</span></div>
      <div class="row"><span class="label">Dokter</span><span class="value">${escapeHtml(selected.doctor)}</span></div>
      <div class="row"><span class="label">${me && me.role !== 'apoteker' ? 'Petugas' : 'Apoteker'}</span><span class="value">${escapeHtml(me?.name ?? 'Apoteker')}</span></div>
      <div class="rule"></div>
      <p class="obat-name">Obat yang diserahkan</p>
      ${drugs}
      <div class="rule"></div>
      <p class="body-text">
        Saya telah menerima penjelasan nama obat, dosis, cara pakai, penyimpanan, dan efek samping,
        serta <strong>setuju menggunakan obat sesuai instruksi</strong> dokter dan apoteker.
      </p>
      <ol class="list">
        <li>Simpan obat sesuai etiket, jauh dari jangkauan anak.</li>
        <li>Hubungi klinik bila timbul reaksi alergi atau keluhan.</li>
        <li>Obat tidak dipindahkan atau dipakai orang lain.</li>
      </ol>
      <div class="sign">
        <div class="box">
          <p>Pasien</p>
          <p class="line">${escapeHtml(selected.patient)}</p>
        </div>
        <div class="box">
          <p>${me && me.role !== 'apoteker' ? 'Petugas Penyerah' : 'Apoteker Penyerah'}</p>
          <p class="line">${escapeHtml(me?.name ?? 'Apoteker')}</p>
        </div>
      </div>
      <p class="foot">Simpan struk ini sebagai bukti persetujuan · ${escapeHtml(CLINIC.name)}</p>
    `;
    if (!printReceipt(`Persetujuan Obat — ${selected.patient}`, body)) {
      pushToast('Izinkan pop-up di browser ini untuk mencetak surat persetujuan.');
    }
  };

  const progress = Math.round((checkedCount / Math.max(1, selected?.items.length ?? 1)) * 100);

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <section className="anim-fade-up flex max-h-[calc(100vh-140px)] flex-col rounded-md border border-border bg-surface shadow-hairline">
        <div className="border-b border-border px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
              <ClipboardList size={13} strokeWidth={1.8} aria-hidden="true" /> Resep Masuk
            </p>
            <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
              {prescriptions.length}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-muted">
            {readyPrescriptions.length > 0
              ? `${readyPrescriptions.length} resep · Ready for Pickup`
              : 'Belum ada resep siap diambil'}
          </p>
        </div>

        {readyPrescriptions.length > 0 && (
          <button
            type="button"
            onClick={togglePickAll}
            className="flex items-center gap-2 border-b border-border bg-surface-alt px-3 py-1.5 text-left text-[10.5px] font-medium text-ink hover:bg-sand"
          >
            <span
              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${
                allPicked ? 'border-brand bg-brand text-white' : 'border-border bg-surface'
              }`}
              aria-hidden="true"
            >
              {allPicked && <Check size={10} strokeWidth={3} />}
            </span>
            Pilih semua yang siap diambil
            <span className="ml-auto font-mono text-[10px] tabular-nums text-muted">
              {pickedReady.length}/{readyPrescriptions.length}
            </span>
          </button>
        )}

        <ul className="scroll-slim flex-1 overflow-y-auto">
          {prescriptions.length === 0 && (
            <li className="px-3 py-8 text-center text-[11px] text-muted">Belum ada resep masuk.</li>
          )}
          {prescriptions.map((rx) => {
            const isSelected = selected?.id === rx.id;
            const isReady = rx.status === 'Ready for Pickup';
            const isPicked = picked.includes(rx.id);
            return (
              <li key={rx.id} className="border-b border-border last:border-b-0">
                <div
                  className={`flex items-stretch border-l-2 ${
                    isSelected ? 'border-brand bg-surface-alt' : 'border-transparent'
                  }`}
                >
                  {isReady ? (
                    <button
                      type="button"
                      onClick={() => togglePick(rx.id)}
                      aria-pressed={isPicked}
                      aria-label={`Pilih ${rx.code} untuk dipanggil`}
                      className="flex w-8 shrink-0 items-start justify-center pt-2.5 hover:bg-sand"
                    >
                      <span
                        className={`flex h-3.5 w-3.5 items-center justify-center rounded-sm border ${
                          isPicked ? 'border-brand bg-brand text-white' : 'border-border bg-surface'
                        }`}
                        aria-hidden="true"
                      >
                        {isPicked && <Check size={10} strokeWidth={3} />}
                      </span>
                    </button>
                  ) : (
                    <span className="w-8 shrink-0" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedId(rx.id)}
                    className="min-w-0 flex-1 py-2 pl-1 pr-3 text-left hover:bg-surface-alt"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11.5px] font-semibold tabular-nums text-ink">
                        {rx.code}
                      </span>
                      <RxStatusPill status={rx.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] font-medium text-ink">
                      {rx.patient}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-muted">
                      {rx.doctor} · {rx.items.length} item · {rx.arrival}
                    </span>
                    {rx.calledAt && (
                      <span className="mt-0.5 block truncate font-mono text-[10px] tabular-nums text-ok-ink">
                        Dipanggil {rx.calledAt} WIB
                      </span>
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="border-t border-border p-2">
          {(pickedReady.length > 0 || lastCall) && (
            <div className="mb-2 rounded-sm border border-border bg-surface-alt">
              <div className="flex items-center justify-between gap-2 border-b border-border px-2 py-1">
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted">
                  {pickedReady.length > 0 ? 'Daftar pasien dipanggil' : 'Panggilan terakhir'}
                </p>
                <span className="font-mono text-[10px] tabular-nums text-muted">
                  {pickedReady.length > 0
                    ? `${pickedReady.length} pasien`
                    : `${lastCall?.at ?? ''} WIB`}
                </span>
              </div>
              <ul className="scroll-slim max-h-[112px] divide-y divide-border overflow-y-auto">
                {(pickedReady.length > 0
                  ? pickedReady.map((rx) => ({ code: rx.code, name: rx.patient }))
                  : lastCall?.patients ?? []
                ).map((patient) => (
                  <li
                    key={patient.code}
                    className="flex items-baseline justify-between gap-2 px-2 py-1"
                  >
                    <span className="font-mono text-[10.5px] font-semibold tabular-nums text-ink">
                      {patient.code}
                    </span>
                    <span className="truncate text-[10.5px] text-muted">{patient.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            disabled={pickedReady.length === 0}
            onClick={callPicked}
            className="tap flex h-9 w-full items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[11.5px] font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:border-border disabled:bg-surface disabled:text-muted focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Megaphone size={13} strokeWidth={1.8} aria-hidden="true" />
            Panggil ke Apotek Sekaligus{pickedReady.length > 0 ? ` (${pickedReady.length})` : ''}
          </button>
          <p className="mt-1 text-center text-[10px] leading-snug text-muted">
            Centang resep Ready for Pickup, lalu panggil beberapa pasien sekaligus.
          </p>
        </div>
      </section>

      <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface shadow-hairline">
        {selected ? (
          <div className="flex h-full flex-col">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold text-ink">{selected.patient}</p>
                <p className="mt-0.5 truncate font-mono text-[10.5px] tabular-nums text-muted">
                  {selected.code} · {selected.id} · {selected.arrival}
                </p>
                <p className="mt-0.5 truncate text-[10.5px] text-muted">
                  {selected.doctor} · {selected.type}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <RxStatusPill status={selected.status} />
                {selected.calledAt && (
                  <p className="font-mono text-[10px] tabular-nums text-muted">
                    Dipanggil {selected.calledAt} WIB
                  </p>
                )}
              </div>
            </div>

            <div className="grid flex-1 content-start gap-4 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_240px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    <ListChecks size={11} strokeWidth={1.9} aria-hidden="true" /> Checklist sediaan
                  </p>
                  <span className="font-mono text-[10px] tabular-nums text-muted">
                    {checkedCount}/{selected.items.length} · {progress}%
                  </span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {selected.items.map((item) => {
                    const checked = (selected.checked ?? []).includes(item.name);
                    const itemStock = stockOf(item.name);
                    const low = itemStock ? itemStock.count < STOCK_THRESHOLD : false;
                    return (
                      <li key={item.name} className="rounded-sm border border-border">
                        <label className="flex cursor-pointer items-start gap-2 px-2.5 py-2">
                          <span
                            className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${
                              checked ? 'border-brand bg-brand text-white' : 'border-border bg-surface'
                            }`}
                            aria-hidden="true"
                          >
                            {checked && <Check size={10} strokeWidth={3} />}
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(item.name)}
                            className="sr-only"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start justify-between gap-2">
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[12px] font-medium text-ink">{item.name}</span>
                                  <span
                                    className={`rounded-sm px-1 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] ${
                                      item.route === 'oral'
                                        ? 'bg-surface-alt text-muted'
                                        : 'bg-sand text-sand-ink'
                                    }`}
                                  >
                                    {etiketOf(item.route)}
                                  </span>
                                </span>
                                <span className="mt-0.5 block text-[10.5px] leading-relaxed text-muted">
                                  {item.application}
                                </span>
                                {item.notes?.trim() && (
                                  <span className="mt-0.5 block text-[10.5px] italic leading-relaxed text-muted">
                                    Keterangan: {item.notes}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-right">
                                <span className="block font-mono text-[10.5px] tabular-nums text-muted">
                                  {item.dosage}
                                </span>
                                <span className="block font-mono text-[10.5px] tabular-nums text-muted">
                                  qty {item.qty}
                                </span>
                              </span>
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-sm px-1 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] ${
                                  low ? 'bg-danger-bg text-danger-ink' : 'bg-ok-bg text-ok-ink'
                                }`}
                              >
                                {low ? 'Stok Rendah' : 'Available'}
                              </span>
                              <span className="font-mono text-[10px] tabular-nums text-muted">
                                {itemStock ? `${itemStock.count} ${itemStock.unit}` : '—'} ·{' '}
                                {formatIDR(priceOf(item.name))}
                              </span>
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="flex flex-col gap-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    Catatan penyiapan
                  </span>
                  <textarea
                    rows={3}
                    value={selected.notes ?? ''}
                    onChange={(event) =>
                      updatePrescription(selected.id, { notes: event.target.value })
                    }
                    placeholder="Catatan racikan, nomor batch, catatan etiket…"
                    className="w-full rounded-sm border border-border bg-surface p-2 text-[11.5px] leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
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
                  className={`flex items-center justify-between gap-2 rounded-sm border px-2.5 py-1.5 text-left text-[11px] ${
                    selected.batchVerified
                      ? 'border-brand bg-sand text-sand-ink'
                      : 'border-border bg-surface text-muted hover:bg-surface-alt'
                  }`}
                >
                  <span>Batch &amp; expiry verified</span>
                  <span
                    className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${
                      selected.batchVerified
                        ? 'border-brand bg-brand text-white'
                        : 'border-border bg-surface'
                    }`}
                    aria-hidden="true"
                  >
                    {selected.batchVerified && <Check size={10} strokeWidth={3} />}
                  </span>
                </button>

                {selected.batchVerified && (
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      Kedaluwarsa batch
                    </span>
                    <DateField
                      value={selected.expiryDate || null}
                      ariaLabel="Tanggal kedaluwarsa batch"
                      placeholder="Pilih tanggal"
                      onChange={(iso) => updatePrescription(selected.id, { expiryDate: iso })}
                    />
                    <span className="mt-1 block text-[10px] leading-relaxed text-muted">
                      Tercetak sebagai <span className="font-mono">ED</span> pada sticker.
                    </span>
                  </label>
                )}
              </div>
            </div>

            <div className="border-t border-border px-4 py-2.5">
              {selected.status === 'Ready for Pickup' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-ok-bg px-3 py-2">
                  <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-ok-ink">
                    <Check size={12} strokeWidth={2.4} aria-hidden="true" /> Ready for Pickup · siap
                    diambil, kasir dinotifikasi
                  </p>
                  <button
                    type="button"
                    onClick={callOne}
                    className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[11.5px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <Megaphone size={12} strokeWidth={1.8} aria-hidden="true" />
                    Panggil ke Apotek
                  </button>
                </div>
              ) : (
                <div className="rounded-sm border border-border bg-surface-alt px-3 py-2">
                  <p className="flex items-center justify-between gap-2 text-[11px] text-ink">
                    <span className="font-medium">
                      {checkedCount}/{selected.items.length} obat sudah dicek — centang semua untuk
                      menandai Ready for Pickup.
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-muted">{progress}%</span>
                  </p>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-sm bg-border" aria-hidden="true">
                    <span
                      className="block h-full bg-brand transition-[width]"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={printStickers}
                    className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11.5px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <Printer size={12} strokeWidth={1.8} aria-hidden="true" />
                    Sticker ({selected.items.length})
                  </button>
                  <button
                    type="button"
                    onClick={printConsent}
                    className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11.5px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <FileSignature size={12} strokeWidth={1.8} aria-hidden="true" />
                    Surat persetujuan
                  </button>
                </div>
                <p className="text-[10px] text-muted">Sticker 60 × 40 mm · surat struk 80 mm</p>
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

      <ToastHost />
    </div>
  );
}
