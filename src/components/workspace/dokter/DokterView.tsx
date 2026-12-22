import { useState, type ReactNode } from 'react';
import { useStore } from '@nanostores/react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ClipboardList,
  Lock,
  Megaphone,
  Pill,
  Plus,
  Search,
  UserRoundCheck,
} from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import Modal from '../../ui/react/Modal';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import MedicalRecordDrawer from './MedicalRecordDrawer';
import RecordDocumentModal from './RecordDocumentModal';
import ClinicalPhotoLightbox from '../../ui/react/ClinicalPhotoLightbox';
import ClinicalPhotoThumb from '../../ui/react/ClinicalPhotoThumb';
import { clinicalPhotoItems, type ClinicalPhotoItem } from '../../../lib/clinicalPhotos';
import AllergyEditor from '../AllergyEditor';
import VisitServices from '../VisitServices';
import {
  $activePatient,
  $bookings,
  $callHistory,
  $catalog,
  $medicalRecords,
  $prescriptions,
  $rxDrafts,
  $soap,
  addDrugEntry,
  completeConsultation,
  emptyMedicalRecord,
  findPatientByRm,
  requestCall,
  saveMedicalRecord,
  saveSoap,
  setBookingAllergies,
  setNeedsPrescription,
  setRxDraft,
  syncTherapyToInvoice,
  updateBookingStatus,
  type Soap,
  type TherapyItem,
} from '../../../stores/clinic';
import { categoryKey, useI18n } from '../../../lib/i18n';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  DEFAULT_HISTORY,
  etiketOf,
  type Drug,
  type PastVisit,
  type RxItem,
} from '../../../stores/seed';
import { ageDetail } from '../../../lib/format';
import { queueOf } from '../../../lib/queue';

const PLAN_CHIPS = ['Chemical Peeling', 'Laser Nd:YAG', 'Kauterisasi', 'Injeksi Intralesi'];

const diagnosisText = (diagnosis: string, icd: string): string => {
  let text = diagnosis.trim();
  const code = icd.trim();
  if (!text) return code;
  if (!code) return text;
  // Rapikan duplikasi lama: "Diagnosis — kode — kode" menjadi satu kali.
  while (text.endsWith(code)) {
    const head = text
      .slice(0, text.length - code.length)
      .replace(/[\s—–-]+$/, '')
      .trim();
    if (!head) break;
    if (head === code || head.endsWith(code)) {
      text = head;
      continue;
    }
    return `${head} — ${code}`;
  }
  if (text.includes(code)) return text;
  if (code.includes(text)) return code;
  return `${text} — ${code}`;
};

const soapLabels: { key: keyof Soap; label: string; hint: string; rows: number }[] = [
  { key: 's', label: 'S — Subjective / Keluhan', hint: 'Keluhan utama, durasi, faktor pemicu.', rows: 3 },
  { key: 'o', label: 'O — Objective / Status Dermatologis & Lokalis', hint: 'Deskripsi lesi, lokasi, distribusi.', rows: 4 },
  { key: 'a', label: 'A — Assessment / Diagnosa (ICD-10)', hint: 'Diagnosa kerja & banding.', rows: 3 },
  { key: 'p', label: 'P — Plan & Tindakan Klinis', hint: 'Terapi, tindakan, edukasi, kontrol.', rows: 4 },
];

const FREQ_OPTIONS = [
  { value: '1', label: '1 × sehari' },
  { value: '2', label: '2 × sehari' },
  { value: '3', label: '3 × sehari' },
  { value: '4', label: '4 × sehari' },
  { value: 'malam', label: '1 × malam' },
  { value: 'bila-perlu', label: 'Bila perlu' },
];

const freqOf = (dosage: string): string => {
  const match = dosage.match(/^(\d+)\s*×/);
  if (match) return match[1] ?? '2';
  return dosage.toLowerCase().includes('malam') ? 'malam' : 'bila-perlu';
};

const dosageOf = (freq: string): string => {
  if (freq === 'malam') return '1 × malam';
  if (freq === 'bila-perlu') return 'Bila perlu';
  return `${freq} × sehari`;
};

const RX_PRESETS = ['1x sehari', '2x sehari', '3x sehari', '1x malam', '2x pagi & malam', 'Oles tipis', 'Sesudah makan'];

interface PanelProps {
  eyebrow: string;
  title: string;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  aside?: ReactNode;
  /** Panel klinis penting (SOAP/resep) selalu terbuka, tanpa toggle. */
  fixedOpen?: boolean;
  className?: string;
}

function Panel({
  eyebrow,
  title,
  icon,
  open,
  onToggle,
  children,
  aside,
  fixedOpen = false,
  className = '',
}: PanelProps) {
  return (
    <section
      className={`anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline ${className}`}
    >
      <div className="flex items-center gap-2 px-4 py-2.5">
        {fixedOpen ? (
          <span className="flex min-w-0 flex-1 items-center justify-between gap-2 py-1">
            <span className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {eyebrow}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                {icon}
                {title}
              </span>
            </span>
          </span>
        ) : (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm py-1 text-left focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <span className="min-w-0">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {eyebrow}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                {icon}
                {title}
              </span>
            </span>
            <ChevronDown
              size={15}
              strokeWidth={1.8}
              aria-hidden="true"
              className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
        )}
        {aside}
      </div>
      {(fixedOpen || open) && <div className="border-t border-border">{children}</div>}
    </section>
  );
}

export default function DokterView() {
  const { t } = useI18n();
  const bookings = useStore($bookings);
  const activeCode = useStore($activePatient);
  const soapMap = useStore($soap);
  const drafts = useStore($rxDrafts);
  const medicalRecords = useStore($medicalRecords);
  const prescriptions = useStore($prescriptions);
  const catalog = useStore($catalog);

  const [panels, setPanels] = useState<Record<string, boolean>>({
    identitas: true,
    soap: true,
    farmasi: true,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLightbox, setHistoryLightbox] = useState<{
    photos: ClinicalPhotoItem[];
    index: number;
  } | null>(null);
  const [viewerVisit, setViewerVisit] = useState<PastVisit | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [allergyOpen, setAllergyOpen] = useState(false);
  const [allergyList, setAllergyList] = useState<string[]>([]);
  const [drugSearch, setDrugSearch] = useState('');
  const [newDrugPrice, setNewDrugPrice] = useState('');
  const callHistory = useStore($callHistory);
  const [callOpen, setCallOpen] = useState(false);
  const [callBusy, setCallBusy] = useState(false);

  // Antrean dokter terbaru di atas (DESC), sama dengan Register.
  const todayQueue = queueOf(bookings, 'today')
    .slice()
    .sort(
      (a, b) =>
        String(b.code).localeCompare(String(a.code), undefined, { numeric: true }) ||
        b.time.localeCompare(a.time),
    );
  const waiting = todayQueue.filter(
    (booking) =>
      booking.category !== 'Resep' &&
      (booking.status === 'Checked-In' || booking.status === 'In Room') &&
      !booking.consultationDone &&
      !booking.profileIncomplete,
  );
  const unverified = todayQueue.filter(
    (booking) =>
      booking.category !== 'Resep' && booking.status === 'Booked' && booking.profileIncomplete,
  );
  const active = waiting.find((booking) => booking.code === activeCode) ?? waiting[0] ?? null;
  const patient = active ? findPatientByRm(active.rm ?? '') : undefined;
  const soap: Soap = active ? soapMap[active.code] ?? { s: active.concern ?? '', o: '', a: '', p: '' } : { s: '', o: '', a: '', p: '' };
  const items: RxItem[] = active ? drafts[active.code] ?? [] : [];
  const storedRecord = active ? medicalRecords[active.code] : undefined;
  const savedSoap = active ? soapMap[active.code] : undefined;
  const firstText = (...values: Array<string | undefined>): string =>
    values.find((value) => (value ?? '').trim() !== '') ?? '';
  const record = active
    ? {
        ...(storedRecord ?? emptyMedicalRecord(active)),
        chiefComplaint: firstText(
          savedSoap?.s,
          storedRecord?.chiefComplaint,
          active.concern,
        ),
        primaryDiagnosis: firstText(savedSoap?.a, storedRecord?.primaryDiagnosis),
        therapy: firstText(savedSoap?.p, storedRecord?.therapy),
        allergies: firstText(storedRecord?.allergies, (active.allergies ?? []).join(', ')),
      }
    : null;
  // Fitzpatrick hanya tampil bila sudah dipilih & disimpan di rekam medis
  // (atau tersimpan pada data kunjungan lama), bukan default untuk pasien baru.
  const savedFitzpatrick = record?.fitzpatrick?.trim() || active?.fitzpatrick?.trim() || '';
  const fitzpatrickLabel = savedFitzpatrick
    ? savedFitzpatrick.toLowerCase().startsWith('fitzpatrick')
      ? savedFitzpatrick
      : `Fitzpatrick ${savedFitzpatrick}`
    : '';

  const updateSoap = (key: keyof Soap, value: string) => {
    if (!active) return;
    saveSoap(active.code, { ...soap, [key]: value } as Soap);
  };

  const appendTo = (key: keyof Soap, text: string) => {
    if (!active) return;
    const current = soap[key];
    saveSoap(active.code, { ...soap, [key]: current ? `${current}\n${text}` : text } as Soap);
  };

  const addDrug = (drug: Drug) => {
    if (!active) return;
    setRxDraft(active.code, [
      ...items,
      {
        name: drug.name,
        route: drug.route,
        dosage: drug.dosage,
        application: drug.application,
        qty: 1,
        source: 'manual',
      },
    ]);
  };

  /** Terapi & Tatalaksana adalah sumber baris obat; resep mengikuti secara langsung. */
  const syncRxFromTherapy = (therapyItems: TherapyItem[]) => {
    if (!active) return;
    const existing = $rxDrafts.get()[active.code] ?? [];
    const manual = existing.filter((item) => item.source !== 'therapy');
    const linked: RxItem[] = therapyItems
      .filter((item) => item.kind === 'Obat' && item.name.trim())
      .map((item) => {
        const name = item.name.trim();
        const drug = catalog.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
        return {
          name: drug?.name ?? name,
          route: drug?.route ?? 'oral',
          dosage: item.instruction || drug?.dosage || '1 × sehari',
          application: drug?.application ?? 'Sesuai instruksi dokter.',
          qty: Math.max(1, item.qty || 1),
          notes: item.instruction || undefined,
          source: 'therapy',
          therapyId: item.id,
        };
      });
    setRxDraft(active.code, [...manual, ...linked]);
  };

  const setItemQty = (index: number, value: string) => {
    if (!active) return;
    const qty = Math.max(1, Number(value.replace(/\D/g, '')) || 1);
    setRxDraft(
      active.code,
      items.map((item, itemIndex) => (itemIndex === index ? { ...item, qty } : item)),
    );
  };

  const setItemNote = (index: number, notes: string) => {
    if (!active) return;
    setRxDraft(
      active.code,
      items.map((item, itemIndex) => (itemIndex === index ? { ...item, notes } : item)),
    );
  };

  const setItemDosage = (index: number, dosage: string) => {
    if (!active) return;
    setRxDraft(
      active.code,
      items.map((item, itemIndex) => (itemIndex === index ? { ...item, dosage } : item)),
    );
  };

  const setItemApplication = (index: number, application: string) => {
    if (!active) return;
    setRxDraft(
      active.code,
      items.map((item, itemIndex) => (itemIndex === index ? { ...item, application } : item)),
    );
  };

  const removeItem = (index: number) => {
    if (!active) return;
    setRxDraft(
      active.code,
      items.filter((_, itemIndex) => itemIndex !== index),
    );
  };

  const openAllergyEditor = () => {
    if (!active) return;
    setAllergyList(active.allergies ?? []);
    setAllergyOpen(true);
  };

  const closeAllergyEditor = () => {
    setAllergyOpen(false);
    setAllergyList([]);
  };

  const saveAllergies = () => {
    if (!active) return;
    setBookingAllergies(active.code, allergyList);
    closeAllergyEditor();
    pushToast(`Alergi ${active.code} diperbarui.`);
  };

  const complete = () => {
    if (!active) return;
    if (active.status !== 'In Room') {
      pushToast(t('doctor.mustStart'), 'warning');
      return;
    }
    if (needsRx && items.length === 0) {
      pushToast('Tambahkan minimal satu obat atau tandai pasien tidak perlu resep.', 'warning');
      return;
    }
    const prescription = completeConsultation(active.code, items);
    pushToast(
      prescription
        ? `Konsultasi ${active.code} selesai · ${prescription.id} dikirim ke apoteker.`
        : `Konsultasi ${active.code} selesai.`,
    );
    setHistoryOpen(false);
  };

  const startConsultation = () => {
    if (!active) return;
    if (active.status === 'In Room') return;
    updateBookingStatus(active.code, 'In Room');
    pushToast(t('doctor.consultStarted', { code: active.code }));
  };

  /** Dokter memanggil pasien langsung; panggilan langsung tayang di layar antrean. */
  const sendCall = async () => {
    if (!active || callBusy) return;
    setCallBusy(true);
    const ok = await requestCall({
      code: active.code,
      name: active.name,
      point: 'dokter',
      status: 'approved',
      requestedBy: me?.name,
    });
    setCallBusy(false);
    if (!ok) {
      pushToast('Panggilan gagal terkirim ke layar. Periksa koneksi lalu coba lagi.', 'error');
      return;
    }
    setCallOpen(false);
    pushToast(`${active.code} dipanggil ke layar antrean.`);
  };

  const history = Array.from(
    new Map(
      bookings
        .filter((booking) => active && booking.rm === active.rm)
        .flatMap((booking) => booking.history ?? [])
        .map((visit) => [visit.code ?? `${visit.date}-${visit.diagnosis}`, visit] as const),
    ).values(),
  );
  const visits = history.length > 0 ? history : (active?.history ?? DEFAULT_HISTORY);

  const needsRx = active?.needsPrescription !== false;

  const openRecordTab = (visit: PastVisit) => {
    if (!active) return;
    setViewerVisit(visit);
  };

  const query = drugSearch.trim().toLowerCase();
  const drugs = query
    ? catalog.filter((drug) => drug.name.toLowerCase().includes(query))
    : catalog;
  const addedNames = new Set(items.map((item) => item.name.toLowerCase()));

  const { mounted, me, allowed } = useWorkspaceAccess(['dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  if (!active) {
    return (
      <div className="space-y-3">
        <div className="rounded-md border border-dashed border-border bg-surface px-6 py-16 text-center">
          <p className="text-sm font-medium text-ink">Tidak ada pasien dalam antrean dokter.</p>
          <p className="mt-1 text-[13px] text-muted">Pasien akan muncul setelah check-in di halaman Register.</p>
        </div>

        <ToastHost />
      </div>
    );
  }

  const consulting = active.status === 'In Room';

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="anim-fade-up flex flex-col rounded-md border border-border bg-surface shadow-hairline lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start">
        <div className="border-b border-border px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Antrean dokter</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <UserRoundCheck size={14} strokeWidth={1.8} aria-hidden="true" /> Daftar Tunggu Saya
          </p>
          <p className="font-mono text-[11px] tabular-nums text-muted">{waiting.length} pasien menunggu</p>
          {unverified.length > 0 && (
            <p className="mt-1.5 rounded-sm bg-warn-bg px-2 py-1 text-[10px] leading-relaxed text-warn-ink">
              {unverified.length} pasien daftar mandiri menunggu verifikasi data di Register.
            </p>
          )}
        </div>
        <ul className="scroll-slim min-h-0 overflow-y-auto">
          {waiting.map((booking) => {
            const isActive = booking.code === active.code;
            return (
              <li key={booking.code} className="border-b border-border last:border-b-0">
                <div
                  className={`flex items-center border-2 transition-colors ${
                    isActive ? 'border-brand bg-surface' : 'border-transparent hover:bg-surface-alt'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      $activePatient.set(booking.code);
                      setHistoryOpen(false);
                    }}
                    className="min-w-0 flex-1 px-4 py-3 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-ink">{booking.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-muted">{booking.code}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="rounded-sm border border-border bg-bg px-1.5 py-0.5 text-[10px] uppercase tracking-[0.06em] text-muted">
                        {t(categoryKey(booking.category))}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-muted">{booking.time}</span>
                    </div>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        {callHistory.length > 0 && (
          <section className="border-t border-border">
            <div className="flex items-center justify-between px-4 py-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <Megaphone size={11} strokeWidth={1.9} aria-hidden="true" /> Riwayat panggilan
              </p>
              <span className="font-mono text-[10px] tabular-nums text-muted">{callHistory.length}</span>
            </div>
            <ul className="scroll-slim max-h-36 space-y-1.5 overflow-y-auto px-3 pb-3">
              {callHistory.slice(0, 5).map((call) => (
                <li
                  key={`${call.code}-${call.calledAt}`}
                  className="flex items-center justify-between gap-3 rounded-sm border border-border px-2.5 py-1.5 text-[11px]"
                >
                  <span className="min-w-0 truncate text-ink">{call.name}</span>
                  <span className="shrink-0 font-mono tabular-nums text-muted">
                    {call.code} · {call.at}
                  </span>
                </li>
              ))}
            </ul>
            {callHistory.length > 5 && (
              <p className="px-4 pb-2 text-[10px] text-muted">
                Menampilkan 5 dari {callHistory.length} panggilan terbaru.
              </p>
            )}
          </section>
        )}
      </aside>

      <div className="space-y-3">
        <Panel
          eyebrow="Identitas pasien"
          title="Data & alergi"
          icon={<UserRoundCheck size={14} strokeWidth={1.8} aria-hidden="true" />}
          open={panels.identitas ?? false}
          className="z-10 lg:sticky lg:top-4"
          onToggle={() => setPanels((current) => ({ ...current, identitas: !current.identitas }))}
        >
          <div className="space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[18px] font-semibold text-ink">{active.name}</h2>
                  <span className="font-mono text-[12px] tabular-nums text-muted">{active.code}</span>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                  <span>{ageDetail(patient?.birthDate ?? active.dob)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {active.gender ?? (patient?.sex === 'P' ? 'Perempuan' : 'Laki-laki')}
                  </span>
                  <span aria-hidden="true">·</span>
                  {/* Dokter perlu identitas lengkap; masking hanya untuk layar publik. */}
                  <span className="font-mono tabular-nums">NIK {active.nik || patient?.nik || '—'}</span>
                  {fitzpatrickLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{fitzpatrickLabel}</span>
                    </>
                  )}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-muted">
                    {(active.allergies ?? []).length > 0 && (
                      <AlertTriangle size={11} strokeWidth={2} className="text-danger-ink" aria-hidden="true" />
                    )}
                    Alergi:
                  </span>
                  {!allergyOpen && (active.allergies ?? []).length === 0 && (
                    <span className="text-xs text-muted">Tidak ada alergi tercatat</span>
                  )}
                  {!allergyOpen &&
                    (active.allergies ?? []).map((allergy) => (
                      <span
                        key={allergy}
                        className="inline-flex items-center rounded-full bg-danger-bg px-2.5 py-1 text-xs font-medium text-danger-ink"
                      >
                        {allergy}
                      </span>
                    ))}
                  {!allergyOpen && (
                    <button
                      type="button"
                      onClick={openAllergyEditor}
                      className="inline-flex h-6 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                    >
                      <Plus size={11} strokeWidth={2} aria-hidden="true" />
                      Tambah
                    </button>
                  )}
                </div>
                {allergyOpen && (
                  <div className="mt-2 max-w-md space-y-2">
                    <AllergyEditor value={allergyList} onChange={setAllergyList} autoFocus />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={closeAllergyEditor}
                        className="h-8 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={saveAllergies}
                        className="h-8 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                      >
                        Simpan
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCallOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  <Megaphone size={13} strokeWidth={1.8} aria-hidden="true" />
                  Panggil
                </button>
                <button
                  type="button"
                  onClick={startConsultation}
                  disabled={active.status === 'In Room'}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-brand bg-surface px-2.5 text-[11px] font-medium text-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Check size={13} strokeWidth={2} aria-hidden="true" />
                  {active.status === 'In Room'
                    ? t('doctor.consulting')
                    : t('doctor.startConsult')}
                </button>
                <button
                  type="button"
                  onClick={() => setRecordOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-brand bg-surface px-2.5 text-[11px] font-medium text-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  <ClipboardList size={13} strokeWidth={1.8} aria-hidden="true" />
                  Rekam Medis
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  Riwayat Kunjungan
                  <span className="rounded-sm bg-surface-alt px-1 font-mono text-[10px] tabular-nums text-muted">
                    {visits.length}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </Panel>

        <div className="relative">
          {!consulting && (
            <div className="absolute inset-0 z-30 flex items-start justify-center rounded-md bg-surface/85 p-4">
              <div className="mt-10 w-full max-w-md rounded-md border border-border bg-surface p-5 text-center shadow-hairline">
                <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
                  <Lock size={18} strokeWidth={1.8} />
                </span>
                <h2 className="mt-3 text-[15px] font-semibold text-ink">{t('doctor.gateTitle')}</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">{t('doctor.gateBody')}</p>
                <button
                  type="button"
                  onClick={startConsultation}
                  className="btn btn-primary mt-4 w-full"
                >
                  {t('doctor.startConsult')}
                </button>
              </div>
            </div>
          )}
          <fieldset disabled={!consulting} className="m-0 min-w-0 space-y-3 border-0 p-0">
        <Panel
          eyebrow="Catatan klinis"
          title="Catatan SOAP"
          icon={<ClipboardList size={14} strokeWidth={1.8} aria-hidden="true" />}
          open
          fixedOpen
          onToggle={() => undefined}
          aside={<span className="font-mono text-[11px] tabular-nums text-muted">{active.code}</span>}
        >
          <div className="space-y-3 p-4 sm:p-5">
            {soapLabels.map((field) => (
              <div key={field.key}>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={`soap-${field.key}`} className="text-[12px] font-medium text-ink">
                    {field.label}
                  </label>
                  {field.key === 'a' && (
                    <button
                      type="button"
                      onClick={() => appendTo('a', 'L70.0 Acne vulgaris')}
                      className="rounded-sm border border-border bg-bg px-2 py-0.5 font-mono text-[10px] tabular-nums text-muted hover:bg-sand hover:text-ink"
                    >
                      L70.0 Acne vulgaris
                    </button>
                  )}
                </div>
                <textarea
                  id={`soap-${field.key}`}
                  rows={field.rows}
                  value={soap[field.key]}
                  onChange={(event) => updateSoap(field.key, event.target.value)}
                  placeholder={field.hint}
                  className="w-full rounded-sm border border-border bg-surface p-3 text-[13px] leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                {field.key === 'p' && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {PLAN_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => appendTo('p', `Tindakan: ${chip}`)}
                        className="rounded-sm border border-border bg-bg px-2 py-1 text-[11px] text-muted hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                      >
                        + {chip}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          eyebrow="Farmasi"
          title="Resep Elektronik"
          icon={<Pill size={14} strokeWidth={1.8} aria-hidden="true" />}
          open
          fixedOpen
          onToggle={() => undefined}
          aside={
            needsRx ? (
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <Plus size={13} strokeWidth={1.9} aria-hidden="true" />
                Tambah Obat
              </button>
            ) : null
          }
        >
          <div className="space-y-3 p-4 sm:p-5">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-sm border border-border bg-bg px-3 py-2.5">
              <input
                type="checkbox"
                checked={needsRx}
                onChange={(event) => {
                  // Jangan hapus item saat dimatikan: saat dicentang lagi, resep
                  // yang sama harus kembali utuh.
                  setNeedsPrescription(active.code, event.target.checked);
                }}
                className="mt-0.5 h-4 w-4 accent-brand"
              />
              <span className="min-w-0">
                <span className="block text-[12px] font-medium text-ink">
                  Pasien memerlukan obat (resep elektronik)
                </span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
                  Hilangkan centang bila pasien tidak perlu obat; resep tidak dikirim ke apoteker.
                </span>
              </span>
            </label>
            {!needsRx ? (
              <p className="rounded-sm border border-dashed border-border px-4 py-6 text-center text-[12px] text-muted">
                Tidak ada resep untuk kunjungan ini.
              </p>
            ) : items.length === 0 ? (
              <p className="rounded-sm border border-dashed border-border px-4 py-6 text-center text-[12px] text-muted">
                Belum ada obat diresepkan. Gunakan “Tambah Obat” untuk memilih dari katalog.
              </p>
            ) : (
              <ul className="border-t border-border">
                {items.map((item, index) => (
                  <li key={`${item.name}-${index}`} className="border-b border-border py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-ink">{item.name}</span>
                          <span
                            className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] ${
                              item.route === 'oral' ? 'bg-surface-alt text-muted' : 'bg-sand text-sand-ink'
                            }`}
                          >
                            {etiketOf(item.route)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted">
                          Isi dosis, aturan pakai, dan jumlah di bawah ini.
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => removeItem(index)}
                          aria-label={`Hapus ${item.name} dari resep`}
                          className="flex h-7 w-7 items-center justify-center rounded-sm text-[16px] leading-none text-muted hover:bg-danger-bg hover:text-danger-ink"
                        >
                          ×
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 grid gap-1.5 sm:grid-cols-[130px_minmax(0,1fr)_100px]">
                      <label className="block">
                        <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                          {t('doctor.dosageOptional')}
                        </span>
                        <input
                          value={item.dosage}
                          onChange={(event) => setItemDosage(index, event.target.value)}
                          placeholder="Opsional"
                          aria-label={`Catatan dosis ${item.name}`}
                          className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                          Aturan Pakai / Catatan
                        </span>
                        <input
                          value={item.application}
                          onChange={(event) => setItemApplication(index, event.target.value)}
                          placeholder="mis. sesudah makan, oles malam"
                          aria-label={`Aturan pakai ${item.name}`}
                          className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                          Jumlah / Durasi
                        </span>
                        <input
                          value={String(item.qty)}
                          onChange={(event) => setItemQty(index, event.target.value)}
                          inputMode="numeric"
                          aria-label={`Jumlah ${item.name}`}
                          className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 font-mono text-[11px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                        />
                      </label>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {RX_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setItemApplication(index, preset)}
                          className="rounded-sm border border-border bg-bg px-1.5 py-0.5 text-[10px] text-muted hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <input
                      value={item.notes ?? ''}
                      onChange={(event) => setItemNote(index, event.target.value)}
                      placeholder="Keterangan etiket (mis. habiskan, oles tipis)"
                      aria-label={`Keterangan ${item.name}`}
                      className="mt-2 h-8 w-full rounded-sm border border-border bg-surface px-2.5 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                    />
                  </li>
                ))}
              </ul>
            )}

          </div>
        </Panel>

        <VisitServices
          code={active.code}
          patient={active.name}
          createdBy={me.name}
          canManage={['dokter', 'apoteker', 'superadmin'].includes(me.role)}
        />

        <div className="anim-fade-up space-y-2 pt-1">
          <button
            type="button"
            onClick={complete}
            disabled={needsRx && items.length === 0}
            className={`btn w-full ${
              needsRx && items.length === 0
                ? 'cursor-not-allowed border-border bg-surface-alt text-muted opacity-100'
                : 'btn-primary'
            }`}
          >
            Selesaikan Konsultasi
          </button>
          <p className="text-[11px] text-muted">
            {!needsRx
              ? 'Pasien ditandai tidak memerlukan resep. Konsultasi tetap bisa diselesaikan.'
              : items.length === 0
                ? 'Tambahkan minimal satu obat atau tandai pasien tidak perlu resep.'
                : `${items.length} item resep akan dikirim ke apoteker dan pasien ditandai selesai.`}
          </p>
        </div>

          </fieldset>
        </div>

        <ToastHost />
      </div>

      {active && viewerVisit && (
        <RecordDocumentModal
          open={viewerVisit !== null}
          onClose={() => setViewerVisit(null)}
          booking={active}
          visit={viewerVisit}
          record={viewerVisit.code ? medicalRecords[viewerVisit.code] : undefined}
        />
      )}

      <ClinicalPhotoLightbox
        photos={historyLightbox?.photos ?? []}
        initialIndex={historyLightbox?.index ?? 0}
        open={historyLightbox !== null}
        onClose={() => setHistoryLightbox(null)}
      />

      {record && (
        <MedicalRecordDrawer
          open={recordOpen}
          onClose={() => setRecordOpen(false)}
          booking={active}
          record={record}
          onTherapyChange={syncRxFromTherapy}
          onSave={(next) => {
            // Rekonsiliasi dua arah: baris resep yang terhubung menjadi sumber
            // nama/jumlah/aturan pakai terapi, dan baris yang dihapus dari
            // resep ikut dihapus dari terapi.
            const linkedRx = items.filter((item) => item.source === 'therapy');
            const therapyItems = (next.therapyItems ?? []).flatMap((item) => {
              if (item.kind !== 'Obat') return [item];
              const rx = linkedRx.find(
                (row) =>
                  row.therapyId === item.id ||
                  row.name.trim().toLowerCase() === item.name.trim().toLowerCase(),
              );
              if (!rx) return [];
              return [
                {
                  ...item,
                  name: rx.name.trim() || item.name,
                  qty: Math.max(1, rx.qty || item.qty),
                  instruction: rx.notes?.trim() || rx.dosage || item.instruction,
                },
              ];
            });
            const saved = { ...next, therapyItems };
            saveMedicalRecord(active.code, saved);
            saveSoap(active.code, {
              s: saved.chiefComplaint || soap.s,
              o: soap.o,
              a: diagnosisText(saved.primaryDiagnosis, saved.icd10) || soap.a,
              p: [saved.therapy, saved.education].filter(Boolean).join('\n') || soap.p,
            });
            syncRxFromTherapy(therapyItems);
            syncTherapyToInvoice(active.code, active.name, therapyItems);
            setRecordOpen(false);
            pushToast(`Rekam medis ${active.code} · ${active.name} tersimpan.`);
          }}
        />
      )}

      <Drawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        eyebrow="Riwayat pasien"
        title={active.name}
        widthClass="sm:w-[500px]"
      >
        <p className="text-[11px] leading-relaxed text-muted">
          Kunjungan sebelumnya untuk No. RM{' '}
          <span className="font-mono text-ink">{active.rm ?? '—'}</span>. Rekam medis tiap kunjungan
          disimpan dan bisa dilihat serta dicetak.
        </p>
        {visits.length === 0 ? (
          <p className="mt-4 rounded-sm border border-dashed border-border px-4 py-8 text-center text-[12px] text-muted">
            Belum ada riwayat kunjungan untuk pasien ini.
          </p>
        ) : (
          <ol className="scroll-slim mt-3 space-y-2">
            {visits.map((visit) => {
              const archived = visit.code ? medicalRecords[visit.code] : undefined;
              const visitPhotos = clinicalPhotoItems(archived);
              return (
                <li key={`${visit.date}-${visit.code ?? visit.diagnosis}`} className="rounded-sm border border-border bg-surface p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] tabular-nums text-muted">{visit.date}</p>
                      <p className="mt-0.5 text-[12px] font-medium text-ink">{visit.diagnosis}</p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{visit.note}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-sm px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.05em] ${
                        archived ? 'bg-ok-bg text-ok-ink' : 'bg-surface-alt text-muted'
                      }`}
                    >
                      {archived ? 'Rekam medis tersimpan' : 'Ringkasan'}
                    </span>
                  </div>
                  {visitPhotos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {visitPhotos.map((photo, photoIndex) => (
                        <ClinicalPhotoThumb
                          key={photo.id}
                          src={photo.url}
                          filename={photo.filename}
                          onClick={() =>
                            setHistoryLightbox({ photos: visitPhotos, index: photoIndex })
                          }
                          className="h-14 w-14 border border-border"
                          imgClassName="h-14 w-14"
                        />
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => openRecordTab(visit)}
                    className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    Lihat rekam medis
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-4 border-t border-border pt-3 text-[10px] leading-relaxed text-muted">
          {visits.length} kunjungan tercatat · {active.name} · {active.code}
        </p>
      </Drawer>

      <Drawer open={pickerOpen} onClose={() => setPickerOpen(false)} eyebrow="Katalog obat" title="Tambah Obat">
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
            placeholder="Cari nama obat..."
            aria-label="Cari obat"
            className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          />
        </div>
        <p className="mt-1.5 text-[11px] text-muted">
          {drugs.length} dari {catalog.length} obat di katalog.
        </p>
        <ul className="mt-2 divide-y divide-border">
          {drugs.map((drug) => {
            const added = addedNames.has(drug.name.toLowerCase());
            return (
              <li
                key={drug.name}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate text-[13px] font-medium text-ink">{drug.name}</span>
                  <span className="shrink-0 rounded-sm bg-surface-alt px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-muted">
                    {etiketOf(drug.route)}
                  </span>
                </div>
                {added ? (
                  <span className="h-7 shrink-0 rounded-sm bg-ok-bg px-2.5 text-[11px] font-medium leading-7 text-ok-ink">
                    Ditambahkan
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => addDrug(drug)}
                    className="h-7 shrink-0 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    + Tambah
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {drugs.length === 0 && query && (
          <div className="mt-3 rounded-sm border border-dashed border-border px-4 py-6 text-center">
            <p className="text-[12px] text-muted">
              “{drugSearch.trim()}” belum ada di katalog.
            </p>
            <p className="mt-2 text-[11px] text-muted">{t('doctor.newDrugPriceLabel')}</p>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-muted">Rp</span>
                <input
                  value={newDrugPrice ? new Intl.NumberFormat('id-ID').format(Number(newDrugPrice)) : ''}
                  onChange={(event) => setNewDrugPrice(event.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  placeholder="0"
                  aria-label={t('doctor.newDrugPriceLabel')}
                  className="h-9 w-full rounded-sm border border-border bg-surface pl-9 pr-2.5 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const name = drugSearch.trim();
                  const price = Number(newDrugPrice || 0);
                  const result = addDrugEntry({
                    name,
                    route: 'oral',
                    dosage: '',
                    application: '',
                    price,
                    count: null,
                    unit: 'unit',
                  });
                  if (!result.ok) {
                    pushToast(result.error ?? 'Obat gagal ditambahkan.', 'error');
                    return;
                  }
                  setRxDraft(active.code, [
                    ...items,
                    {
                      name,
                      route: 'oral',
                      dosage: '',
                      application: '',
                      qty: 1,
                      price,
                      source: 'manual',
                    },
                  ]);
                  setDrugSearch('');
                  setNewDrugPrice('');
                  pushToast(t('doctor.newDrugAdded', { name }));
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
              >
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                {t('doctor.newDrugAdd')}
              </button>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-muted">{t('doctor.newDrugUnlimitedHint')}</p>
          </div>
        )}
      </Drawer>

      <Modal
        open={callOpen && Boolean(active)}
        onClose={() => setCallOpen(false)}
        labelledBy="call-title"
        zClass="z-[65]"
        panelClassName="w-full max-w-[400px] rounded-md border border-border bg-surface p-5 shadow-hairline"
      >
        {active && (
          <>
            <h2 id="call-title" className="text-[17px] font-semibold text-ink">
              Panggil pasien ke ruang dokter?
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Panggilan akan langsung tampil dan terdengar di layar antrean.
            </p>
            <div className="mt-3 rounded-sm border border-border bg-surface-alt px-3 py-2">
              <p className="text-[13px] font-medium text-ink">{active.name}</p>
              <p className="font-mono text-[11px] tabular-nums text-muted">
                {active.code} · {active.time} WIB
              </p>
            </div>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={callBusy}
                onClick={() => setCallOpen(false)}
                className="tap h-11 flex-1 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={callBusy}
                onClick={() => void sendCall()}
                className="tap inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-3 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Megaphone size={14} strokeWidth={1.9} aria-hidden="true" />
                {callBusy ? 'Mengirim…' : 'Panggil sekarang'}
              </button>
            </div>
          </>
        )}
      </Modal>

      {prescriptions.length === 0 && null}
    </div>
  );
}
