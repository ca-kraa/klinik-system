import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '@nanostores/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Megaphone,
  Pill,
  Plus,
  Search,
  ShieldCheck,
  UserRoundCheck,
} from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import MedicalRecordDrawer from './MedicalRecordDrawer';
import VisitRecordModal from './VisitRecordModal';
import {
  $activePatient,
  $bookings,
  $callRequests,
  $catalog,
  $medicalRecords,
  $prescriptions,
  $rxDrafts,
  $soap,
  approveCall,
  completeConsultation,
  emptyMedicalRecord,
  findPatientByRm,
  rejectCall,
  saveMedicalRecord,
  saveSoap,
  setBookingAllergies,
  setRxDraft,
  syncTherapyToInvoice,
  updateBookingStatus,
  type CallRequest,
  type Soap,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  DEFAULT_HISTORY,
  etiketOf,
  type Drug,
  type PastVisit,
  type RxItem,
} from '../../../stores/seed';
import { ageDetail, maskNik } from '../../../lib/format';
import { queueOf } from '../../../lib/queue';

const PLAN_CHIPS = ['Chemical Peeling', 'Laser Nd:YAG', 'Kauterisasi', 'Injeksi Intralesi'];

const soapLabels: { key: keyof Soap; label: string; hint: string; rows: number }[] = [
  { key: 's', label: 'S — Subjective / Keluhan', hint: 'Keluhan utama, durasi, faktor pemicu.', rows: 3 },
  { key: 'o', label: 'O — Objective / Status Dermatologis & Lokalis', hint: 'Deskripsi lesi, lokasi, distribusi.', rows: 4 },
  { key: 'a', label: 'A — Assessment / Diagnosa (ICD-10)', hint: 'Diagnosa kerja & banding.', rows: 3 },
  { key: 'p', label: 'P — Plan & Tindakan Klinis', hint: 'Terapi, tindakan, edukasi, kontrol.', rows: 4 },
];

/** Jadwal minum obat ditentukan dokter, bukan apoteker. */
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

/** Preset aturan pakai sekali klik, dipakai pada tiap item resep. */
const RX_PRESETS = ['1x sehari', '2x sehari', '3x sehari', '1x malam', '2x pagi & malam', 'Oles tipis', 'Sesudah makan'];

interface PanelProps {
  eyebrow: string;
  title: string;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  aside?: ReactNode;
}

/** Bagian bisa dilipat supaya halaman dokter tetap ringkas. */
function Panel({ eyebrow, title, icon, open, onToggle, children, aside }: PanelProps) {
  return (
    <section className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
      <div className="flex items-center gap-2 px-4 py-2.5">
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
        {aside}
      </div>
      {open && <div className="border-t border-border">{children}</div>}
    </section>
  );
}

export default function DokterView() {
  const bookings = useStore($bookings);
  const activeCode = useStore($activePatient);
  const soapMap = useStore($soap);
  const drafts = useStore($rxDrafts);
  const medicalRecords = useStore($medicalRecords);
  const prescriptions = useStore($prescriptions);
  const catalog = useStore($catalog);

  // Semua panel ringkas secara default agar tidak perlu scroll jauh.
  const [panels, setPanels] = useState<Record<string, boolean>>({
    identitas: true,
    soap: false,
    farmasi: false,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [allergyOpen, setAllergyOpen] = useState(false);
  const [allergyDraft, setAllergyDraft] = useState('');
  const [allergyList, setAllergyList] = useState<string[]>([]);
  const [drugSearch, setDrugSearch] = useState('');
  const [recordView, setRecordView] = useState<PastVisit | null>(null);

  // Validasi panggilan: front desk mengajukan, dokter menyetujui atau menolak.
  const callRequests = useStore($callRequests);
  const pendingCalls = callRequests.filter((request) => request.status === 'pending');
  const [rejectTarget, setRejectTarget] = useState<CallRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const pendingSeen = useRef(0);
  useEffect(() => {
    if (pendingCalls.length > pendingSeen.current) {
      pushToast(`${pendingCalls.length} permintaan panggilan menunggu validasi dokter.`);
    }
    pendingSeen.current = pendingCalls.length;
  }, [pendingCalls.length]);

  const todayQueue = queueOf(bookings, 'today');
  // Pasien daftar mandiri yang datanya belum diverifikasi tidak masuk antrean panggilan.
  const waiting = todayQueue.filter(
    (booking) =>
      (booking.status === 'Checked-In' || booking.status === 'In Room') && !booking.profileIncomplete,
  );
  const unverified = todayQueue.filter(
    (booking) => booking.status === 'Booked' && booking.profileIncomplete,
  );
  const active = waiting.find((booking) => booking.code === activeCode) ?? waiting[0] ?? null;
  const patient = active ? findPatientByRm(active.rm ?? '') : undefined;
  const soap: Soap = active ? soapMap[active.code] ?? { s: active.concern ?? '', o: '', a: '', p: '' } : { s: '', o: '', a: '', p: '' };
  const items: RxItem[] = active ? drafts[active.code] ?? [] : [];
  const storedRecord = active ? medicalRecords[active.code] : undefined;
  const savedSoap = active ? soapMap[active.code] : undefined;
  const firstText = (...values: Array<string | undefined>): string =>
    values.find((value) => (value ?? '').trim() !== '') ?? '';
  // Rekam medis dan SOAP di halaman utama berbagi data yang sama supaya dokter
  // tidak perlu mengisi keluhan, diagnosis, dan terapi dua kali.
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
      },
    ]);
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

  const setItemFrequency = (index: number, freq: string) => {
    if (!active) return;
    setRxDraft(
      active.code,
      items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, dosage: dosageOf(freq) } : item,
      ),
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
    setAllergyDraft('');
    setAllergyOpen(true);
  };

  const closeAllergyEditor = () => {
    setAllergyOpen(false);
    setAllergyDraft('');
    setAllergyList([]);
  };

  /** Enter menambah satu alergi ke daftar; simpan baru menulis ke store. */
  const stageAllergy = () => {
    const next = allergyDraft
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (next.length === 0) return;
    setAllergyList((current) => Array.from(new Set([...current, ...next])));
    setAllergyDraft('');
  };

  const saveAllergies = () => {
    if (!active) return;
    setBookingAllergies(active.code, allergyList);
    closeAllergyEditor();
    pushToast(`Alergi ${active.code} diperbarui.`);
  };

  const complete = () => {
    if (!active) return;
    if (items.length === 0) {
      pushToast('Tambahkan minimal satu obat sebelum menyelesaikan konsultasi.');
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

  /** Tutup kunjungan tanpa resep: pasien keluar dari antrean dokter. */
  const finishPatient = () => {
    if (!active) return;
    updateBookingStatus(active.code, 'Completed');
    $activePatient.set(null);
    setHistoryOpen(false);
    pushToast(`Kunjungan ${active.code} · ${active.name} diselesaikan.`);
  };

  // Riwayat digabung dari semua kunjungan pasien dengan No. RM yang sama.
  const history = Array.from(
    new Map(
      bookings
        .filter((booking) => active && booking.rm === active.rm)
        .flatMap((booking) => booking.history ?? [])
        .map((visit) => [visit.date, visit] as const),
    ).values(),
  );
  const visits = history.length > 0 ? history : (active?.history ?? DEFAULT_HISTORY);

  // Pencarian katalog hanya mencocokkan nama obat.
  const query = drugSearch.trim().toLowerCase();
  const drugs = query
    ? catalog.filter((drug) => drug.name.toLowerCase().includes(query))
    : catalog;
  const addedNames = new Set(items.map((item) => item.name.toLowerCase()));

  const { mounted, me, allowed } = useWorkspaceAccess(['dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const validationPanel = pendingCalls.length > 0 && (
    <section className="anim-fade-up rounded-md border border-border bg-warn-bg p-4 shadow-hairline">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-[12px] font-semibold text-warn-ink">
            <Megaphone size={13} strokeWidth={1.9} aria-hidden="true" />
            Validasi panggilan pasien
          </p>
          <p className="mt-0.5 text-[11px] text-warn-ink/80">
            {pendingCalls.length} permintaan dari front desk menunggu persetujuan dokter. Panggilan
            belum diputar sebelum disetujui.
          </p>
        </div>
      </div>
      <ul className="mt-2 space-y-2">
        {pendingCalls.map((request) => (
          <li
            key={request.id}
            className="rounded-sm border border-border bg-surface p-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-ink">
                  <span className="font-mono tabular-nums">{request.code}</span> · {request.name}
                </p>
                <p className="text-[10px] text-muted">
                  Diajukan front desk ({request.requestedBy}) pukul {request.at} WIB
                </p>
              </div>
              {rejectTarget?.id === request.id ? (
                <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                  <input
                    value={rejectReason}
                    onChange={(event) => setRejectReason(event.target.value)}
                    placeholder="Alasan penolakan"
                    aria-label={`Alasan menolak panggilan ${request.code}`}
                    className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-surface px-2 text-[11px] text-ink placeholder:text-muted sm:w-[180px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      rejectCall(request.id, me.id, rejectReason);
                      setRejectTarget(null);
                      setRejectReason('');
                      pushToast(`Panggilan ${request.code} ditolak.`);
                    }}
                    className="h-7 rounded-sm bg-danger-bg px-2 text-[11px] font-medium text-danger-ink"
                  >
                    Tolak
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTarget(null);
                      setRejectReason('');
                    }}
                    className="h-7 rounded-sm px-1.5 text-[11px] text-muted hover:text-ink"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const call = approveCall(request.id, me.id);
                      if (call) pushToast(`Panggilan ${call.code} divalidasi dan diputar.`);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-sm border border-brand bg-brand px-2 text-[11px] font-medium text-white hover:bg-brand-hover"
                  >
                    <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" /> Setujui
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRejectTarget(request);
                      setRejectReason('');
                    }}
                    className="h-7 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                  >
                    Tolak
                  </button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  if (!active) {
    return (
      <div className="space-y-3">
        {validationPanel}
        <div className="rounded-md border border-dashed border-border bg-surface px-6 py-16 text-center">
          <p className="text-sm font-medium text-ink">Tidak ada pasien dalam antrean dokter.</p>
          <p className="mt-1 text-[13px] text-muted">Pasien akan muncul setelah check-in di halaman Register.</p>
        </div>
        <ToastHost />
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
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
        <ul>
          {waiting.map((booking) => {
            const isActive = booking.code === active.code;
            return (
              <li key={booking.code} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => {
                    $activePatient.set(booking.code);
                    setHistoryOpen(false);
                  }}
                  className={`w-full border-2 px-4 py-3 text-left transition-colors ${
                    isActive ? 'border-brand bg-surface' : 'border-transparent hover:bg-surface-alt'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-ink">{booking.name}</span>
                    <span className="font-mono text-[11px] tabular-nums text-muted">{booking.code}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="rounded-sm border border-border bg-bg px-1.5 py-0.5 text-[10px] uppercase tracking-[0.06em] text-muted">
                      {booking.category}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-muted">{booking.time}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <div className="space-y-3">
        {validationPanel}
        <Panel
          eyebrow="Identitas pasien"
          title="Data & alergi"
          icon={<UserRoundCheck size={14} strokeWidth={1.8} aria-hidden="true" />}
          open={panels.identitas ?? false}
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
                  <span>{active.gender ?? patient?.sex === 'P' ? 'Perempuan' : 'Laki-laki'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">NIK {maskNik(active.nik ?? patient?.nik)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{active.fitzpatrick ?? 'Fitzpatrick III'}</span>
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-muted">Alergi:</span>
                  {!allergyOpen && (active.allergies ?? []).length === 0 && (
                    <span className="text-[11px] text-muted">Tidak ada alergi tercatat</span>
                  )}
                  {!allergyOpen &&
                    (active.allergies ?? []).map((allergy) => (
                      <span
                        key={allergy}
                        className="inline-flex items-center gap-1 rounded-sm bg-danger-bg px-2 py-0.5 text-[11px] font-medium text-danger-ink"
                      >
                        <AlertTriangle size={10} strokeWidth={2} aria-hidden="true" />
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
                  <div className="mt-2 max-w-md rounded-sm border border-border bg-bg p-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {allergyList.length === 0 ? (
                        <span className="text-[11px] text-muted">
                          Belum ada alergi. Tulis di bawah lalu tekan Enter.
                        </span>
                      ) : (
                        allergyList.map((allergy) => (
                          <span
                            key={allergy}
                            className="inline-flex items-center gap-1 rounded-sm bg-danger-bg px-2 py-0.5 text-[11px] font-medium text-danger-ink"
                          >
                            <AlertTriangle size={10} strokeWidth={2} aria-hidden="true" />
                            {allergy}
                            <button
                              type="button"
                              onClick={() =>
                                setAllergyList((current) => current.filter((item) => item !== allergy))
                              }
                              aria-label={`Hapus alergi ${allergy}`}
                              className="ml-0.5 rounded-sm px-0.5 text-[12px] leading-none text-danger-ink hover:bg-surface/60 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              ×
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        stageAllergy();
                      }}
                      className="mt-2 flex gap-2"
                    >
                      <input
                        autoFocus
                        value={allergyDraft}
                        onChange={(event) => setAllergyDraft(event.target.value)}
                        placeholder="Tulis alergi, tekan Enter untuk menambah"
                        aria-label="Tambah alergi"
                        className="h-8 min-w-0 flex-1 rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt"
                      />
                      <button
                        type="submit"
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                      >
                        <Plus size={11} strokeWidth={2} aria-hidden="true" />
                        Tambah
                      </button>
                    </form>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                      <p className="text-[10px] leading-relaxed text-muted">
                        Setiap Enter menambah satu alergi ke daftar.
                      </p>
                      <div className="flex shrink-0 gap-1.5">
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
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={finishPatient}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  <CheckCircle2 size={13} strokeWidth={1.8} aria-hidden="true" />
                  Selesaikan Pasien
                </button>
                <a
                  href="/workspace/panggilan"
                  target="_blank"
                  rel="noopener"
                  title="Pemanggilan pasien dilakukan dari layar antrean"
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  <Megaphone size={13} strokeWidth={1.8} aria-hidden="true" />
                  Panggil di Layar Antrean
                </a>
                <button
                  type="button"
                  onClick={() => setRecordOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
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

        <Panel
          eyebrow="Catatan klinis"
          title="Catatan SOAP"
          icon={<ClipboardList size={14} strokeWidth={1.8} aria-hidden="true" />}
          open={panels.soap ?? false}
          onToggle={() => setPanels((current) => ({ ...current, soap: !current.soap }))}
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
          open={panels.farmasi ?? false}
          onToggle={() => setPanels((current) => ({ ...current, farmasi: !current.farmasi }))}
          aside={
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              <Plus size={13} strokeWidth={1.9} aria-hidden="true" />
              Tambah Obat
            </button>
          }
        >
          <div className="p-4 sm:p-5">
            {items.length === 0 ? (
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
                          Dosis / Frekuensi
                        </span>
                        <Select
                          value={freqOf(item.dosage)}
                          ariaLabel={`Dosis / frekuensi ${item.name}`}
                          options={FREQ_OPTIONS}
                          onChange={(value) => setItemFrequency(index, value)}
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

        <div className="anim-fade-up space-y-2 pt-1">
          <button
            type="button"
            onClick={complete}
            disabled={items.length === 0}
            className="h-11 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50"
          >
            Selesaikan Konsultasi
          </button>
          <p className="text-[11px] text-muted">
            {items.length === 0
              ? 'Tambahkan minimal satu obat untuk menyelesaikan konsultasi.'
              : `${items.length} item resep akan dikirim ke apoteker dan pasien ditandai selesai.`}
          </p>
        </div>

        <ToastHost />
      </div>

      {record && (
        <MedicalRecordDrawer
          open={recordOpen}
          onClose={() => setRecordOpen(false)}
          booking={active}
          record={record}
          onSave={(next) => {
            saveMedicalRecord(active.code, next);
            // Sinkron dua arah: perubahan di drawer langsung tercermin pada SOAP.
            saveSoap(active.code, {
              s: next.chiefComplaint || soap.s,
              o: soap.o,
              a:
                [next.primaryDiagnosis, next.icd10].filter(Boolean).join(' — ') || soap.a,
              p: [next.therapy, next.education].filter(Boolean).join('\n') || soap.p,
            });
            // Obat pada tabel terapi ikut masuk draf resep yang dibaca farmasi.
            const existingRx = $rxDrafts.get()[active.code] ?? [];
            const additions: RxItem[] = (next.therapyItems ?? [])
              .filter((item) => item.kind === 'Obat' && item.name.trim())
              .filter((item) => !existingRx.some((rx) => rx.name === item.name.trim()))
              .map((item) => {
                const drug = catalog.find(
                  (entry) => entry.name.toLowerCase() === item.name.trim().toLowerCase(),
                );
                return {
                  name: drug?.name ?? item.name.trim(),
                  route: drug?.route ?? 'topical',
                  dosage: item.instruction || drug?.dosage || '1 × sehari',
                  application: drug?.application ?? 'Sesuai instruksi dokter.',
                  qty: item.qty,
                  notes: item.instruction || undefined,
                } as RxItem;
              });
            if (additions.length > 0) setRxDraft(active.code, [...existingRx, ...additions]);
            // Tindakan pada tabel terapi langsung masuk tagihan modul kasir.
            syncTherapyToInvoice(active.code, active.name, next.therapyItems ?? []);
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
                  <button
                    type="button"
                    onClick={() => setRecordView(visit)}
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
        {drugs.length === 0 && (
          <p className="mt-3 rounded-sm border border-dashed border-border px-4 py-6 text-center text-[12px] text-muted">
            Obat tidak ditemukan. Coba kata kunci lain.
          </p>
        )}
      </Drawer>

      {recordView && (
        <VisitRecordModal
          open
          onClose={() => setRecordView(null)}
          booking={active}
          visit={recordView}
          record={recordView.code ? medicalRecords[recordView.code] : undefined}
        />
      )}

      {prescriptions.length === 0 && null}
    </div>
  );
}
