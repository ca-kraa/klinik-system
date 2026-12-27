import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import {
  Check,
  ClipboardList,
  Eye,
  FileSignature,
  ListChecks,
  Megaphone,
  Pill,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Select from '../../ui/react/Select';
import Drawer from '../../ui/react/Drawer';
import CurrencyInput from '../../ui/react/CurrencyInput';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { RxStatusPill } from '../../ui/react/StatusPill';
import {
  $bookings,
  $catalog,
  $invoices,
  $medicalRecords,
  $prescriptions,
  $stock,
  createPrescriptionFromBooking,
  requestCall,
  toggleRxCheck,
  updateBookingStatus,
  updatePrescription,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { canCompleteVisit } from '../../../lib/permissions';
import { DEEP_LINK_EVENT, type DeepLinkIntent } from '../../../lib/deepLink';
import { useI18n } from '../../../lib/i18n';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import RefreshButton from '../../ui/react/RefreshButton';
import WhatsAppActions from '../../ui/react/WhatsAppActions';
import {
  CLINIC,
  dateOfBooking,
  etiketOf,
  stockStatusOf,
  type RxItem,
} from '../../../stores/seed';
import { formatDmy, todayIso } from '../../../lib/date';
import RecordDocumentModal from '../dokter/RecordDocumentModal';
import { formatClock, formatIDR } from '../../../lib/format';
import { escapeHtml, printReceipt } from '../../../lib/print';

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
  const { t } = useI18n();
  const prescriptions = useStore($prescriptions);
  const bookings = useStore($bookings);
  const stock = useStore($stock);
  const catalog = useStore($catalog);
  const invoices = useStore($invoices);
  const medicalRecords = useStore($medicalRecords);
  const priceOf = (name: string) => catalog.find((drug) => drug.name === name)?.price ?? 0;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deepRx, setDeepRx] = useState<string | null>(null);
  const [tab, setTab] = useState<'incoming' | 'archive'>('incoming');
  const [archiveQuery, setArchiveQuery] = useState('');
  const [archiveFrom, setArchiveFrom] = useState('');
  const [archiveTo, setArchiveTo] = useState('');
  const [archiveDetailId, setArchiveDetailId] = useState<string | null>(null);
  const [recordOpen, setRecordOpen] = useState(false);
  const [onlineCode, setOnlineCode] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [drugSearch, setDrugSearch] = useState('');
  const [manual, setManual] = useState<{
    name: string;
    dosage: string;
    application: string;
    route: RxItem['route'];
    qty: string;
    price: string;
  }>({
    name: '',
    dosage: '',
    application: '',
    route: 'oral',
    qty: '1',
    price: '',
  });

  const stockOf = (name: string) => stock.find((item) => item.name === name);
  const stockByRef = (ref: string) =>
    stock.find((item) => item.name === ref) ?? stock.find((item) => item.code === ref);
  const dispensedPrescriptions = prescriptions
    .filter((rx) => rx.status === 'Completed')
    .slice()
    .sort((a, b) =>
      String(b.dispensedAt ?? b.calledAt ?? '').localeCompare(String(a.dispensedAt ?? a.calledAt ?? '')),
    );
  const archiveRows = dispensedPrescriptions.filter((rx) => {
    const when = String(rx.dispensedAt ?? '').slice(0, 10);
    if (archiveFrom && when && when < archiveFrom) return false;
    if (archiveTo && when && when > archiveTo) return false;
    const q = archiveQuery.trim().toLowerCase();
    if (!q) return true;
    const booking = bookings.find((row) => row.code === rx.code);
    return [
      rx.patient,
      rx.doctor,
      rx.code,
      rx.id,
      booking?.concern ?? '',
      ...rx.items.map((item) => item.name),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
  const archiveDetail = archiveDetailId
    ? prescriptions.find((rx) => rx.id === archiveDetailId) ?? null
    : null;
  const archiveDetailBooking = archiveDetail
    ? bookings.find((row) => row.code === archiveDetail.code)
    : undefined;
  const archiveHistory = archiveDetail
    ? prescriptions
        .filter((rx) => rx.id !== archiveDetail.id && rx.patient === archiveDetail.patient)
        .slice()
        .sort((a, b) => String(b.arrival).localeCompare(String(a.arrival)))
    : [];
  const totalOf = (rx: (typeof prescriptions)[number]) =>
    rx.items.reduce((sum, item) => sum + Math.max(0, Number(item.qty) || 0) * priceFor(item), 0);
  // Resep selesai tidak lagi tampil di antrean Resep Masuk.
  // Antrean obat FIFO: resep yang lebih dulu masuk dilayani lebih dulu.
  const activePrescriptions = prescriptions
    .filter((rx) => rx.status !== 'Completed')
    // Resep yang masih menunggu pembayaran di front desk belum masuk antrean
    // apoteker; setelah invoice lunas, resep otomatis tampil di sini.
    .filter(
      (rx) =>
        !invoices.some((invoice) => invoice.code === rx.code && invoice.status === 'Open'),
    )
    .sort((a, b) => String(a.arrival).localeCompare(String(b.arrival)) || a.id.localeCompare(b.id, undefined, { numeric: true }));

  const selected = activePrescriptions.find((item) => item.id === selectedId) ?? activePrescriptions[0] ?? null;
  const selectedBooking = selected
    ? bookings.find((booking) => booking.code === selected.code)
    : undefined;
  const checkedCount = selected
    ? selected.items.filter((item) => (selected.checked ?? []).includes(item.name)).length
    : 0;
  // Deep link `view-prescription`: pilih resep yang ditunjuk oleh tautan.
  useEffect(() => {
    const handler = (event: Event) => {
      const intent = (event as CustomEvent<DeepLinkIntent>).detail;
      if (intent?.action === 'view-prescription' && intent.params.prescriptionId) {
        setDeepRx(intent.params.prescriptionId);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, handler);
    return () => window.removeEventListener(DEEP_LINK_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!deepRx) return;
    const active = prescriptions.find((rx) => rx.id === deepRx && rx.status !== 'Completed');
    if (active) {
      setDeepRx(null);
      setTab('incoming');
      setSelectedId(active.id);
      return;
    }
    const archived = prescriptions.find((rx) => rx.id === deepRx);
    if (archived) {
      setDeepRx(null);
      setTab('archive');
      setArchiveDetailId(archived.id);
      return;
    }
    if (prescriptions.length > 0) {
      pushToast(t('deepLink.notFound'), 'error');
      setDeepRx(null);
    }
  }, [deepRx, prescriptions, t]);

  const readyPrescriptions = activePrescriptions.filter((rx) => rx.status === 'Ready for Pickup');
  const onlineRx = bookings.filter(
    (booking) =>
      booking.category === 'Resep' &&
      booking.prescriptionVerified === true &&
      booking.status !== 'Completed' &&
      dateOfBooking(booking) === todayIso(),
  );

  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const printStickers = () => {
    if (!selected) return;
    const win = window.open('', '_blank', 'width=520,height=680');
    if (!win) {
      pushToast(t('pharmacy.printStickerBlocked'), 'error');
      return;
    }
    const printDate = formatDmy(todayIso());
    const expiry = selected.expiryDate ? formatDmy(selected.expiryDate) : '';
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
              <span>${escapeHtml(selected.code)}</span>
            </div>
            <div class="note">Ref: ${escapeHtml(selected.id)}</div>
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
    win.onafterprint = () => win.close();
    win.setTimeout(() => win.print(), 300);
    pushToast(t('pharmacy.printStickerOpened'));
  };

  /** Serahkan obat = tandai resep dan kunjungan selesai setelah obat diserahkan. */
  const dispenseMedicine = () => {
    if (!selected || !canCompleteVisit(me.role)) {
      if (selected && !canCompleteVisit(me.role)) {
        pushToast(t('pharmacy.completeForbidden'), 'error');
      }
      return;
    }
    updatePrescription(selected.id, {
      status: 'Completed',
      dispensedAt: new Date().toISOString(),
      dispensedBy: me?.name || me?.id || undefined,
    });
    updateBookingStatus(selected.code, 'Completed');
    setSelectedId(null);
    pushToast(`${selected.code} selesai · obat sudah diserahkan.`);
  };

  const toggleItem = (itemName: string) => {
    if (!selected) return;
    const wasChecked = (selected.checked ?? []).includes(itemName);
    const result = toggleRxCheck(selected.id, itemName);
    if (!result.ok) {
      pushToast(result.error ?? 'Stok obat tidak mencukupi.', 'error');
      return;
    }
    if (!wasChecked && checkedCount + 1 >= selected.items.length) {
      pushToast(`${selected.code} siap · lanjut pembayaran di front desk.`);
    }
  };

  const onlineBooking = onlineRx.find((booking) => booking.code === onlineCode) ?? null;
  const priceFor = (item: RxItem) => item.price ?? priceOf(item.name);

  const addRxItem = (item: RxItem) => {
    if (!selected) return;
    if (selected.items.some((row) => row.name.trim().toLowerCase() === item.name.trim().toLowerCase())) {
      pushToast(`${item.name} sudah ada di checklist resep ini.`, 'warning');
      return;
    }
    updatePrescription(selected.id, { items: [...selected.items, item] });
    pushToast(`${item.name} ditambahkan ke antrean ${selected.code}.`);
  };

  const updateRxItem = (index: number, patch: Partial<RxItem>) => {
    if (!selected || selected.status === 'Completed') return;
    updatePrescription(selected.id, {
      items: selected.items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    });
  };

  const removeRxItem = (name: string) => {
    if (!selected) return;
    // Bila item sudah dicentang, kembalikan stok terbatas sebelum dihapus.
    if ((selected.checked ?? []).includes(name)) toggleRxCheck(selected.id, name);
    updatePrescription(selected.id, {
      items: selected.items.filter((item) => item.name !== name),
      checked: (selected.checked ?? []).filter((item) => item !== name),
    });
  };

  const processOnline = () => {
    if (!onlineBooking) return;
    const rx = createPrescriptionFromBooking(onlineBooking.code);
    if (!rx) {
      pushToast(t('pharmacy.onlineNotFound'), 'error');
      return;
    }
    setSelectedId(rx.id);
    setOnlineCode(null);
    if (rx.items.length === 0) setPickerOpen(true);
    pushToast(`${onlineBooking.code} dibuka untuk ${rx.patient}. Tambahkan obat lalu selesaikan.`);
  };

  const filteredDrugs = drugSearch.trim()
    ? catalog.filter((drug) =>
        drug.name.toLowerCase().includes(drugSearch.trim().toLowerCase()),
      )
    : catalog;

  const printConsent = () => {
    if (!selected) return;
    const today = formatDmy(todayIso());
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
      <p class="sub center mono">${escapeHtml(selected.code)} · ${escapeHtml(today)}</p>
      <p class="sub center">Ref: ${escapeHtml(selected.id)}</p>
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
        <li>Hubungi praktik bila timbul reaksi alergi atau keluhan.</li>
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
      pushToast(t('pharmacy.printConsentBlocked'), 'error');
      return;
    }
    pushToast(t('pharmacy.printConsentOpened'));
  };

  const progress = Math.round((checkedCount / Math.max(1, selected?.items.length ?? 1)) * 100);
  // Tombol Panggil/Bayar mengikuti state yang sama dengan progress bar.
  // Status dari server bisa tertinggal, jadi checklist penuh juga dianggap siap.
  const readyForPickup = selected
    ? selected.status === 'Ready for Pickup' ||
      (selected.items.length > 0 && checkedCount >= selected.items.length)
    : false;

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface p-0.5" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'incoming'}
          onClick={() => setTab('incoming')}
          className={`h-8 rounded-sm px-3 text-[11.5px] font-medium ${
            tab === 'incoming' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'
          }`}
        >
          {t('pharmacy.tabIncoming')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'archive'}
          onClick={() => setTab('archive')}
          className={`h-8 rounded-sm px-3 text-[11.5px] font-medium ${
            tab === 'archive' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'
          }`}
        >
          {t('pharmacy.archiveTitle')} ({dispensedPrescriptions.length})
        </button>
      </div>
      {tab === 'incoming' ? (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <section className="anim-fade-up flex max-h-[calc(100vh-140px)] flex-col rounded-md border border-border bg-surface shadow-hairline">
        <div className="border-b border-border px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
              <ClipboardList size={13} strokeWidth={1.8} aria-hidden="true" /> {t('pharmacy.incomingRx')}
            </p>
            <div className="flex items-center gap-2">
              <RefreshButton />
              <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                {activePrescriptions.length}
              </span>
            </div>
          </div>
          <p className="mt-0.5 text-[10.5px] text-muted">
            {readyPrescriptions.length > 0
              ? t('pharmacy.readyCount', { count: readyPrescriptions.length })
              : t('pharmacy.notReadyYet')} · {t('queue.sortFifo')}
          </p>
        </div>

        <ul className="scroll-slim flex-1 overflow-y-auto">
          {activePrescriptions.length === 0 && (
            <li className="px-3 py-8 text-center text-[11px] text-muted">{t('pharmacy.noRx')}</li>
          )}
          {activePrescriptions.map((rx) => {
            const isSelected = selected?.id === rx.id;
            return (
              <li key={rx.id} className="border-b border-border last:border-b-0">
                <div
                  className={`flex items-stretch border-l-2 ${
                    isSelected ? 'border-brand bg-surface-alt' : 'border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(rx.id)}
                    className="min-w-0 flex-1 py-2 pl-3 pr-3 text-left hover:bg-surface-alt"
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
                      {rx.arrival} · {t('pharmacy.itemCount', { count: rx.items.length })}
                    </span>
                    {rx.calledAt && (
                      <span className="mt-0.5 block truncate font-mono text-[10px] tabular-nums text-ok-ink">
                        {t('pharmacy.calledAt', { time: rx.calledAt })}
                      </span>
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="border-t border-border">
          <div className="flex items-center justify-between gap-2 bg-surface-alt px-3 py-2">
            <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
              <Pill size={12} strokeWidth={1.9} aria-hidden="true" /> {t('pharmacy.onlineRx')}
            </p>
            <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
              {onlineRx.length}
            </span>
          </div>
          {onlineRx.length === 0 ? (
            <p className="px-3 py-3 text-center text-[10.5px] text-muted">
              {t('pharmacy.noOnlineRx')}
            </p>
          ) : (
            <ul className="scroll-slim max-h-[168px] divide-y divide-border overflow-y-auto">
              {onlineRx.map((booking) => (
                <li
                  key={booking.code}
                  role="button"
                  tabIndex={0}
                  onClick={() => setOnlineCode(booking.code)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setOnlineCode(booking.code);
                    }
                  }}
                  className="cursor-pointer px-3 py-2 transition-colors hover:bg-surface-alt focus-visible:bg-surface-alt focus-visible:outline-none"
                  title={t('pharmacy.openOnlineDetail')}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-ink">
                      {booking.code}
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        void requestCall({
                          code: booking.code,
                          name: booking.name,
                          point: 'apoteker',
                        }).then((ok) =>
                          pushToast(
                            ok
                              ? t('pharmacy.calledToPharmacy', { code: booking.code })
                              : t('pharmacy.callFailed'),
                            ok ? 'success' : 'error',
                          ),
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink hover:bg-sand"
                    >
                      <Megaphone size={10} strokeWidth={1.9} aria-hidden="true" /> {t('payment.call')}
                    </button>
                  </div>
                  <p className="mt-0.5 truncate text-[11.5px] font-medium text-ink">{booking.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-muted">
                    {booking.prescription?.doctorName ? `${booking.prescription.doctorName} · ` : ''}
                    {booking.prescription?.note ?? booking.concern ?? t('pharmacy.doctorRx')}
                  </p>
                  {booking.prescription?.photo ? (
                    <a
                      href={booking.prescription.photo}
                      target="_blank"
                      rel="noopener"
                      onClick={(event) => event.stopPropagation()}
                      className="mt-1 inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                    >
                      <Eye size={10} strokeWidth={1.9} aria-hidden="true" /> {t('pharmacy.view')}
                    </a>
                  ) : (
                    <p className="mt-0.5 truncate text-[10px] text-muted">
                      {t('pharmacy.photoUnavailable')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-border p-2">
          <a
            href="/workspace/panggilan"
            target="_blank"
            rel="noopener"
            className="tap flex h-9 w-full items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[11.5px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            {t('pharmacy.openQueueScreen')}
          </a>
          <p className="mt-1 text-center text-[10px] leading-snug text-muted">
            {t('pharmacy.queueScreenHint')}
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
                  {selected.code} · {selected.arrival}
                </p>
                <p className="mt-0.5 truncate text-[10.5px] text-muted">
                  {selected.doctor} · {selected.type} · <span className="font-mono">Ref: {selected.id}</span>
                </p>
                <p className="mt-0.5 text-[10.5px] text-muted">
                  <span className="font-medium text-ink">{t('pharmacy.complaint')}:</span>{' '}
                  {selectedBooking?.concern?.trim() || t('pharmacy.noComplaint')}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRecordOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                  >
                    <FileSignature size={12} strokeWidth={1.8} aria-hidden="true" />
                    {t('pharmacy.medicalRecordReadOnly')}
                  </button>
                </div>
                <WhatsAppActions
                  className="mt-1.5 w-fit"
                  compact
                  phone={selectedBooking?.phone}
                  name={selected.patient}
                  defaultTemplate="prescription"
                  vars={{
                    queueNumber: selected.code,
                    pickupTime: `${selected.arrival} WIB`,
                  }}
                />
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <RxStatusPill status={selected.status} />
                {selected.calledAt && (
                  <p className="font-mono text-[10px] tabular-nums text-muted">
                    {t('pharmacy.calledAt', { time: selected.calledAt })}
                  </p>
                )}
              </div>
            </div>

            <div className="grid flex-1 content-start gap-4 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_240px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    <ListChecks size={11} strokeWidth={1.9} aria-hidden="true" /> {t('pharmacy.checklist')}
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] tabular-nums text-muted">
                      {checkedCount}/{selected.items.length} · {progress}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10.5px] font-medium text-ink hover:bg-sand"
                    >
                      <Plus size={11} strokeWidth={2} aria-hidden="true" /> {t('stock.addDrug')}
                    </button>
                  </div>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {selected.items.map((item, itemIndex) => {
                    const checked = (selected.checked ?? []).includes(item.name);
                    const itemStock = stockOf(item.name);
                    const isCompound = Boolean(
                      itemStock?.isCompound && (itemStock.compoundIngredients?.length ?? 0) > 0,
                    );
                    const status = stockStatusOf(itemStock?.count);
                    const blocked = status === 'out';
                    const low = status === 'low' || status === 'out';
                    const stockText =
                      status === 'unlimited'
                        ? t('stock.unlimitedCount')
                        : itemStock
                          ? `${itemStock.count ?? 0} ${itemStock.unit}`
                          : '—';
                    const badge = blocked
                      ? t('stock.outBadge')
                      : status === 'low'
                        ? t('stock.lowBadge')
                        : t('stock.availableBadge');
                    return (
                      <li
                        key={`${item.name}-${itemIndex}`}
                        className={`rounded-md border p-3 transition-colors ${
                          checked
                            ? 'border-brand bg-ok-bg'
                            : 'border-border-strong bg-surface hover:border-brand/60'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            aria-label={item.name}
                            disabled={selected.status === 'Completed'}
                            onClick={() => toggleItem(item.name)}
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-60 ${
                              checked ? 'border-brand bg-brand text-white' : 'border-border bg-surface'
                            }`}
                          >
                            {checked && <Check size={10} strokeWidth={3} aria-hidden="true" />}
                          </button>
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
                                {selected.status === 'Completed' ? (
                                  <span className="mt-0.5 block text-[10.5px] leading-relaxed text-muted">
                                    {item.application || '—'}
                                  </span>
                                ) : null}
                                {item.notes?.trim() && (
                                  <span className="mt-0.5 block text-[10.5px] italic leading-relaxed text-muted">
                                    Keterangan: {item.notes}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-right">
                                <span className="block font-mono text-[10.5px] tabular-nums text-muted">
                                  {selected.status === 'Completed' ? item.dosage : `qty ${item.qty}`}
                                </span>
                                {selected.status === 'Completed' && (
                                  <span className="block font-mono text-[10.5px] tabular-nums text-muted">
                                    qty {item.qty}
                                  </span>
                                )}
                              </span>
                            </span>
                            {selected.status !== 'Completed' && (
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                <label className="block">
                                  <span className="mb-0.5 block text-[10px] font-medium uppercase tracking-[0.08em] text-muted">
                                    Dosis / aturan
                                  </span>
                                  <input
                                    value={item.dosage}
                                    onChange={(event) => updateRxItem(itemIndex, { dosage: event.target.value })}
                                    placeholder="mis. 1 × sehari"
                                    aria-label={`Dosis ${item.name}`}
                                    className="h-8 w-full rounded-sm border border-border bg-surface px-2 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                                  />
                                </label>
                                <label className="block">
                                  <span className="mb-0.5 block text-[10px] font-medium uppercase tracking-[0.08em] text-muted">
                                    Aturan pakai
                                  </span>
                                  <input
                                    value={item.application}
                                    onChange={(event) => updateRxItem(itemIndex, { application: event.target.value })}
                                    placeholder="mis. sesudah makan"
                                    aria-label={`Aturan pakai ${item.name}`}
                                    className="h-8 w-full rounded-sm border border-border bg-surface px-2 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                                  />
                                </label>
                              </div>
                            )}
                            <span className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-sm px-1 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] ${
                                  low ? 'bg-danger-bg text-danger-ink' : 'bg-ok-bg text-ok-ink'
                                }`}
                              >
                                {badge}
                              </span>
                              <span className="font-mono text-[10px] tabular-nums text-muted">
                                {stockText} · {formatIDR(priceFor(item))}
                              </span>
                            </span>
                            {isCompound && itemStock && (
                              <span className="mt-1.5 block rounded-sm border border-border bg-surface-alt px-2 py-1.5 text-[10.5px] leading-relaxed text-muted">
                                <span className="block font-medium text-ink">
                                  {t('pharmacy.ingredientBreakdown')}
                                </span>
                                {(itemStock.compoundIngredients ?? []).map((ingredient, ingIndex) => {
                                  const source = stockByRef(ingredient.medicineId);
                                  const per = Math.max(0, Math.round(Number(ingredient.qty) || 0));
                                  const units = Math.max(1, Math.round(Number(item.qty) || 1));
                                  return (
                                    <span key={`${ingredient.medicineId}-${ingIndex}`} className="block">
                                      {source?.name ?? ingredient.medicineId} · {per}{' '}
                                      {source?.unit ?? 'unit'} {t('pharmacy.ingredientPerUnit')} × {units} ={' '}
                                      <span className="font-medium text-ink">
                                        {per * units} {source?.unit ?? 'unit'}
                                      </span>
                                    </span>
                                  );
                                })}
                              </span>
                            )}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="flex flex-col gap-2">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    {t('pharmacy.prepNote')}
                  </span>
                  <textarea
                    rows={3}
                    value={selected.notes ?? ''}
                    onChange={(event) =>
                      updatePrescription(selected.id, { notes: event.target.value })
                    }
                    placeholder={t('pharmacy.prepNotePh')}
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
                  <span>{t('pharmacy.batchVerified')}</span>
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
                      {t('pharmacy.batchExpiry')}
                    </span>
                    <DateField
                      value={selected.expiryDate || null}
                      ariaLabel={t('pharmacy.batchExpiryAria')}
                      placeholder={t('pharmacy.pickDate')}
                      onChange={(iso) => updatePrescription(selected.id, { expiryDate: iso })}
                    />
                    <span className="mt-1 block text-[10px] leading-relaxed text-muted">
                      {t('pharmacy.printedAs')} <span className="font-mono">ED</span> {t('pharmacy.onSticker')}
                    </span>
                  </label>
                )}
              </div>
            </div>

            <div className="border-t border-border px-4 py-2.5">
              {readyForPickup ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-ok-bg px-3 py-2">
                  <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-ok-ink">
                    <Check size={12} strokeWidth={2.4} aria-hidden="true" /> Ready for Pickup · siap
                    diambil &amp; dibayar di apotek
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void requestCall({
                          code: selected.code,
                          name: selected.patient,
                          point: 'apoteker',
                        }).then((ok) => {
                          if (!ok) {
                            pushToast(
                              'Panggilan gagal terkirim ke layar. Periksa koneksi lalu coba lagi.',
                              'error',
                            );
                            return;
                          }
                          updatePrescription(selected.id, { calledAt: formatClock(new Date()) });
                          pushToast(`${selected.code} dipanggil ke apotek.`);
                        });
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[11.5px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                    >
                      <Megaphone size={12} strokeWidth={1.8} aria-hidden="true" />
                      {t('payment.call')}
                    </button>
                    {canCompleteVisit(me.role) && (
                      <button
                        type="button"
                        onClick={dispenseMedicine}
                        className="btn btn-primary btn-sm"
                      >
                        <Check size={12} strokeWidth={2} aria-hidden="true" />
                        {t('pharmacy.dispenseComplete')}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-sm border border-border bg-surface-alt px-3 py-2">
                  <p className="flex items-center justify-between gap-2 text-[11px] text-ink">
                    <span className="font-medium">
                      {t('pharmacy.checkProgress', { checked: checkedCount, total: selected.items.length })}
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
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={printStickers}
                    className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11.5px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <Printer size={12} strokeWidth={1.8} aria-hidden="true" />
                    {t('pharmacy.sticker')} ({selected.items.length})
                  </button>
                  <button
                    type="button"
                    onClick={printConsent}
                    className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11.5px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <FileSignature size={12} strokeWidth={1.8} aria-hidden="true" />
                    {t('pharmacy.consentLetter')}
                  </button>
                </div>
                <p className="text-[10px] text-muted">Sticker 60 × 40 mm · surat struk 80 mm</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium text-ink">{t('pharmacy.noRx')}</p>
            <p className="mt-1 text-[12px] text-muted">{t('pharmacy.rxWillAppear')}</p>
          </div>
        )}
      </section>
    </div>
      ) : (
        <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
          <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t('pharmacy.archiveTitle')}
              </p>
              <p className="mt-0.5 text-[13px] font-semibold text-ink">
                {t('pharmacy.archiveDesc')}
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="relative min-w-0 flex-1 sm:w-[240px]">
                <Search
                  size={14}
                  strokeWidth={1.7}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  value={archiveQuery}
                  onChange={(event) => setArchiveQuery(event.target.value)}
                  placeholder={t('pharmacy.archiveSearch')}
                  aria-label={t('pharmacy.archiveSearch')}
                  className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </div>
              <label className="flex items-center gap-1.5 text-[10.5px] text-muted">
                {t('pharmacy.archiveFrom')}
                <input
                  type="date"
                  value={archiveFrom}
                  onChange={(event) => setArchiveFrom(event.target.value)}
                  className="h-9 rounded-sm border border-border bg-surface px-2 text-[11px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[10.5px] text-muted">
                {t('pharmacy.archiveTo')}
                <input
                  type="date"
                  value={archiveTo}
                  onChange={(event) => setArchiveTo(event.target.value)}
                  className="h-9 rounded-sm border border-border bg-surface px-2 text-[11px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
            </div>
          </div>
          {archiveRows.length === 0 ? (
            <p className="px-4 py-12 text-center text-[12px] text-muted">
              {t('pharmacy.archiveEmpty')}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {archiveRows.map((rx) => (
                <li key={rx.id}>
                  <button
                    type="button"
                    onClick={() => setArchiveDetailId(rx.id)}
                    className="block w-full px-4 py-3 text-left transition-colors hover:bg-surface-alt focus-visible:bg-surface-alt focus-visible:outline-none"
                  >
                    <span className="flex flex-wrap items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block text-[12.5px] font-medium text-ink">
                          {rx.patient}
                          <span className="ml-2 font-mono text-[10.5px] tabular-nums text-muted">
                            {rx.code} · {rx.id}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[10.5px] text-muted">
                          {rx.doctor} ·{' '}
                          {rx.dispensedAt
                            ? new Date(rx.dispensedAt).toLocaleString('id-ID')
                            : rx.arrival}
                        </span>
                        <span className="mt-1 block truncate text-[11px] text-ink">
                          {rx.items.map((item) => `${item.name} ×${item.qty}`).join(', ') || '—'}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-mono text-[11.5px] tabular-nums text-ink">
                          {formatIDR(totalOf(rx))}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-muted">
                          {t('pharmacy.dispensedBy')}: {rx.dispensedBy ?? '—'}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Drawer
        open={onlineBooking !== null}
        onClose={() => setOnlineCode(null)}
        eyebrow={t('pharmacy.onlineRx')}
        title={onlineBooking?.name ?? t('pharmacy.rxDetail')}
        widthClass="sm:w-[480px]"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setOnlineCode(null)}
              className="h-10 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
            >
              {t('common.close')}
            </button>
            <button
              type="button"
              onClick={processOnline}
              className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
            >
              {t('pharmacy.processAtPharmacy')}
            </button>
          </div>
        }
      >
        {onlineBooking && (
          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-2 rounded-sm border border-border bg-surface-alt p-3 text-[12px]">
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{t('pharmacy.queueNo')}</dt>
                <dd className="mt-0.5 font-mono tabular-nums text-ink">{onlineBooking.code}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{t('pharmacy.patient')}</dt>
                <dd className="mt-0.5 text-ink">{onlineBooking.name}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{t('pharmacy.doctor')}</dt>
                <dd className="mt-0.5 text-ink">
                  {onlineBooking.prescription?.doctorName ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{t('pharmacy.note')}</dt>
                <dd className="mt-0.5 text-ink">
                  {onlineBooking.prescription?.note ?? onlineBooking.concern ?? '—'}
                </dd>
              </div>
            </dl>
            {onlineBooking.prescription?.photo ? (
              <div className="overflow-hidden rounded-sm border border-border">
                <img
                  src={onlineBooking.prescription.photo}
                  alt={`Resep ${onlineBooking.code}`}
                  className="max-h-[360px] w-full bg-surface-alt object-contain"
                />
                {onlineBooking.prescription.photoName && (
                  <p className="border-t border-border px-2.5 py-2 text-[10px] text-muted">
                    {onlineBooking.prescription.photoName}
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-sm border border-dashed border-border px-3 py-6 text-center text-[12px] text-muted">
                {t('pharmacy.photoUnavailable')}
              </p>
            )}
            <p className="text-[11px] leading-relaxed text-muted">
              {t('pharmacy.processHelp')}
            </p>
          </div>
        )}
      </Drawer>

      <Drawer
        open={pickerOpen && selected !== null}
        onClose={() => setPickerOpen(false)}
        eyebrow={selected ? `${selected.code} · Ref: ${selected.id}` : undefined}
        title={t('stock.addDrug')}
        widthClass="sm:w-[520px]"
      >
        {selected && (
          <div className="space-y-4">
            <div className="relative">
              <Search
                size={15}
                strokeWidth={1.6}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                value={drugSearch}
                onChange={(event) => setDrugSearch(event.target.value)}
                placeholder={t('pharmacy.searchCatalogPh')}
                aria-label={t('pharmacy.searchCatalogAria')}
                className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </div>
            <ul className="scroll-slim max-h-64 divide-y divide-border overflow-y-auto rounded-sm border border-border">
              {filteredDrugs.map((drug) => (
                <li key={drug.name} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-medium text-ink">{drug.name}</p>
                    <p className="truncate text-[10.5px] text-muted">
                      {etiketOf(drug.route)} · {drug.dosage} · {formatIDR(drug.price)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      addRxItem({
                        name: drug.name,
                        route: drug.route,
                        dosage: drug.dosage,
                        application: drug.application,
                        qty: 1,
                        price: drug.price,
                        source: 'manual',
                      })
                    }
                    className="h-7 shrink-0 rounded-sm border border-border bg-surface px-2 text-[10.5px] font-medium text-ink hover:bg-sand"
                  >
                    + {t('pharmacy.addItem')}
                  </button>
                </li>
              ))}
              {filteredDrugs.length === 0 && (
                <li className="px-3 py-4 text-center text-[11px] text-muted">
                  {t('pharmacy.noCatalogMatch')}
                </li>
              )}
            </ul>

            <div className="rounded-sm border border-border bg-surface-alt p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('pharmacy.manualDrug')}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-medium text-ink">{t('stock.fieldName')}</span>
                  <input
                    value={manual.name}
                    onChange={(event) =>
                      setManual((current) => ({ ...current, name: event.target.value }))
                    }
                    placeholder={t('pharmacy.manualNamePh')}
                    className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-ink">{t('pharmacy.manualDosage')}</span>
                  <input
                    value={manual.dosage}
                    onChange={(event) =>
                      setManual((current) => ({ ...current, dosage: event.target.value }))
                    }
                    placeholder={t('pharmacy.manualDosagePh')}
                    className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                  />
                </label>
                <div>
                  <span className="mb-1 block text-[11px] font-medium text-ink">{t('pharmacy.manualType')}</span>
                  <Select
                    value={manual.route}
                    ariaLabel={t('pharmacy.manualTypeAria')}
                    size="xs"
                    options={[
                      { value: 'oral', label: t('pharmacy.manualTypeOral') },
                      { value: 'topikal', label: t('pharmacy.manualTypeTopical') },
                    ]}
                    onChange={(next) =>
                      setManual((current) => ({
                        ...current,
                        route: next as RxItem['route'],
                      }))
                    }
                  />
                </div>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-medium text-ink">{t('pharmacy.manualApplication')}</span>
                  <input
                    value={manual.application}
                    onChange={(event) =>
                      setManual((current) => ({ ...current, application: event.target.value }))
                    }
                    placeholder={t('pharmacy.manualApplicationPh')}
                    className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-ink">{t('pharmacy.manualQty')}</span>
                  <input
                    value={manual.qty}
                    onChange={(event) =>
                      setManual((current) => ({
                        ...current,
                        qty: event.target.value.replace(/\D/g, ''),
                      }))
                    }
                    inputMode="numeric"
                    className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-ink">{t('pharmacy.manualPrice')}</span>
                  <CurrencyInput
                    value={manual.price ? Number(manual.price) : null}
                    onChange={(next) =>
                      setManual((current) => ({
                        ...current,
                        price: next === null ? '' : String(next),
                      }))
                    }
                    placeholder="0"
                    className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-2.5 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  const name = manual.name.trim();
                  if (name.length < 2) {
                    pushToast(t('pharmacy.manualNameError'), 'warning');
                    return;
                  }
                  const price = Math.max(0, Number(manual.price) || 0);
                  addRxItem({
                    name,
                    route: manual.route,
                    dosage: manual.dosage.trim() || '1 × sehari',
                    application: manual.application.trim(),
                    qty: Math.max(1, Number(manual.qty) || 1),
                    price,
                    source: 'manual',
                  });
                  setManual({
                    name: '',
                    dosage: '',
                    application: '',
                    route: 'oral',
                    qty: '1',
                    price: '',
                  });
                }}
                className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
              >
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                Tambah obat manual
              </button>
            </div>

            {selected.items.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Item di resep
                </p>
                <ul className="mt-1 divide-y divide-border rounded-sm border border-border">
                  {selected.items.map((item, index) => (
                    <li
                      key={`${item.name}-${index}`}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[12px] text-ink">{item.name}</p>
                        <p className="text-[10.5px] text-muted">
                          qty {item.qty} · {formatIDR(priceFor(item))}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeRxItem(item.name)}
                        aria-label={`Hapus ${item.name}`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-danger-bg hover:text-danger-ink"
                      >
                        <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {selectedBooking && (
        <RecordDocumentModal
          open={recordOpen}
          onClose={() => setRecordOpen(false)}
          canPrint={me.role !== 'apoteker'}
          booking={selectedBooking}
          visit={{
            date: selected ? formatDmy(todayIso()) : '',
            diagnosis:
              (selected && medicalRecords[selected.code]?.primaryDiagnosis?.trim()) ||
              selected?.notes ||
              'Konsultasi umum',
            note:
              (selected && medicalRecords[selected.code]?.therapy?.trim()) ||
              (selected && medicalRecords[selected.code]?.followUpPlan?.trim()) ||
              'Tidak ada catatan tindakan.',
            code: selected?.code,
          }}
          record={selected ? medicalRecords[selected.code] : undefined}
        />
      )}

      <Drawer
        open={archiveDetail !== null}
        onClose={() => setArchiveDetailId(null)}
        eyebrow={t('pharmacy.archiveTitle')}
        title={archiveDetail?.patient ?? t('pharmacy.archiveDetail')}
        widthClass="sm:w-[560px]"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setArchiveDetailId(null)}
              className="h-10 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
            >
              {t('common.close')}
            </button>
          </div>
        }
      >
        {archiveDetail && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-2 rounded-sm border border-border bg-surface-alt p-3 text-[12px]">
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('pharmacy.queueNo')}
                </dt>
                <dd className="mt-0.5 font-mono tabular-nums text-ink">
                  {archiveDetail.code} · {archiveDetail.id}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('pharmacy.doctor')}
                </dt>
                <dd className="mt-0.5 text-ink">{archiveDetail.doctor}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('pharmacy.dispensedAt')}
                </dt>
                <dd className="mt-0.5 text-ink">
                  {archiveDetail.dispensedAt
                    ? new Date(archiveDetail.dispensedAt).toLocaleString('id-ID')
                    : archiveDetail.arrival}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('pharmacy.dispensedBy')}
                </dt>
                <dd className="mt-0.5 text-ink">{archiveDetail.dispensedBy ?? '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('pharmacy.complaint')}
                </dt>
                <dd className="mt-0.5 text-ink">
                  {archiveDetailBooking?.concern?.trim() || t('pharmacy.noComplaint')}
                </dd>
              </div>
            </dl>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('pharmacy.checklist')}
              </p>
              <ul className="mt-1.5 divide-y divide-border rounded-sm border border-border">
                {archiveDetail.items.map((item, index) => (
                  <li key={`${item.name}-${index}`} className="px-3 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium text-ink">{item.name}</p>
                        <p className="mt-0.5 text-[10.5px] text-muted">
                          {etiketOf(item.route)} · {item.dosage} · {item.application || '—'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-[10.5px] tabular-nums text-muted">qty {item.qty}</p>
                        <p className="font-mono text-[10.5px] tabular-nums text-muted">
                          {formatIDR(priceFor(item))}
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-2 flex items-center justify-between rounded-sm bg-surface-alt px-3 py-2 text-[12px]">
                <span className="font-medium text-ink">{t('pharmacy.total')}</span>
                <span className="font-mono tabular-nums text-ink">
                  {formatIDR(totalOf(archiveDetail))}
                </span>
              </p>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('pharmacy.rxHistory')}
              </p>
              {archiveHistory.length === 0 ? (
                <p className="mt-1.5 rounded-sm border border-dashed border-border px-3 py-3 text-[11px] text-muted">
                  {t('pharmacy.rxHistoryEmpty')}
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1.5">
                  {archiveHistory.map((rx) => (
                    <li key={rx.id} className="rounded-sm border border-border px-3 py-2">
                      <p className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono tabular-nums text-muted">
                          {rx.dispensedAt
                            ? new Date(rx.dispensedAt).toLocaleDateString('id-ID')
                            : rx.arrival}{' '}
                          · {rx.code}
                        </span>
                        <RxStatusPill status={rx.status} />
                      </p>
                      <p className="mt-1 text-[11px] text-ink">
                        {rx.items.map((item) => `${item.name} ×${item.qty}`).join(', ') || '—'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted">{rx.doctor}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ToastHost />
    </div>
  );
}
