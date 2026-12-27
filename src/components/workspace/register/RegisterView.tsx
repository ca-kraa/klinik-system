import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '@nanostores/react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Stethoscope,
  FileImage,
  FlaskConical,
  ListOrdered,
  Mars,
  ScanLine,
  Search,
  ShieldCheck,
  Ticket,
  UserPlus,
  Venus,
  X,
} from 'lucide-react';
import DateField from '../../ui/react/DateField';
import PhoneInput from '../../forms/PhoneInput';
import WhatsAppActions from '../../ui/react/WhatsAppActions';
import Drawer from '../../ui/react/Drawer';
import Segmented from '../../ui/react/Segmented';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { DEEP_LINK_EVENT, type DeepLinkIntent } from '../../../lib/deepLink';
import QrScanDrawer, { parseQrPayload } from './QrScanDrawer';
import PrescriptionPhotoViewer from './PrescriptionPhotoViewer';
import RefreshButton from '../../ui/react/RefreshButton';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import { $settings, isClosedOn } from '../../../stores/settings';
import {
  $bookings,
  $services,
  $slots,
  $staff,
  addPatient,
  availableSlotsOn,
  cancelBooking,
  completeBookingProfile,
  createBooking,
  findActiveQueue,
  findPatientByNik,
  findPatientByPhone,
  findPatientByRm,
  nextMemberNumber,
  nextPatientRm,
  searchPatients,
  updateBookingStatus,
  updatePatient,
  verifyPrescription,
  type NewPatientInput,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { DOCTOR, dateOfBooking, type Booking, type Patient, type VisitCategory } from '../../../stores/seed';
import {
  ageDetail,
  digitsOnly,
  formatTime,
} from '../../../lib/format';
import { queueOf } from '../../../lib/queue';
import { formatDmy, isSlotPast, todayIso } from '../../../lib/date';
import { translateNow, useI18n, type TranslationKey } from '../../../lib/i18n';

interface PatientStage {
  labelKey: TranslationKey;
  tone: string;
}

const initialsOf = (name: string) =>
  name
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

/** Posisi pasien di alur layanan, diturunkan dari status + tahap kunjungan. */
const stageOf = (booking: Booking): PatientStage => {
  if (booking.status === 'Completed') {
    return { labelKey: 'status.completed', tone: 'bg-ok-bg text-ok-ink' };
  }
  if (booking.status === 'Waiting Medicine') {
    return { labelKey: 'status.waitingMedicine', tone: 'bg-violet-bg text-violet-ink' };
  }
  if (booking.consultationDone) {
    return { labelKey: 'register.stageWaitingMedicine', tone: 'bg-violet-bg text-violet-ink' };
  }
  if (booking.category === 'Resep' && booking.prescriptionVerified) {
    return { labelKey: 'register.stageWithPharmacy', tone: 'bg-violet-bg text-violet-ink' };
  }
  if (booking.category === 'Resep') {
    return { labelKey: 'register.stageWaitingMedicine', tone: 'bg-warn-bg text-warn-ink' };
  }
  if (booking.status === 'In Room') {
    return { labelKey: 'register.stageWithDoctor', tone: 'bg-info-bg text-info-ink' };
  }
  if (booking.status === 'Checked-In') {
    return { labelKey: 'register.stageWaitingDoctor', tone: 'bg-surface-alt text-ink' };
  }
  // Booking manual maupun online langsung tampil di antrean sebagai
  // "Menunggu Verifikasi" tanpa perlu dipindai lebih dulu.
  if (booking.status === 'Booked') {
    return { labelKey: 'register.stagePendingVerification', tone: 'bg-warn-bg text-warn-ink' };
  }
  return { labelKey: 'status.booked', tone: 'bg-surface-alt text-muted' };
};

const STATUS_KEY: Record<Booking['status'], TranslationKey> = {
  Booked: 'status.booked',
  'Checked-In': 'status.checkedIn',
  'In Room': 'status.inRoom',
  'Waiting Medicine': 'status.waitingMedicine',
  Completed: 'status.completed',
};

const scanStatusLabel = (status: Booking['status']): string =>
  status === 'Booked'
    ? translateNow('register.scanBooked')
    : status === 'Checked-In'
      ? translateNow('register.scanCheckedIn')
      : status === 'In Room'
        ? translateNow('register.scanInRoom')
        : status === 'Waiting Medicine'
          ? translateNow('status.waitingMedicine')
          : translateNow('register.scanDone');

const VISIT_OPTIONS: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: 'Kulit', labelKey: 'register.optSkin' },
  { value: 'Kelamin', labelKey: 'register.optVenereology' },
  { value: 'Estetika', labelKey: 'register.optAesthetic' },
  { value: 'Resep', labelKey: 'register.optRx' },
];

const SEX_OPTIONS: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: 'L', labelKey: 'register.sexMale' },
  { value: 'P', labelKey: 'register.sexFemale' },
];

const MARITAL_OPTIONS: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: 'Belum menikah', labelKey: 'register.maritalSingle' },
  { value: 'Menikah', labelKey: 'register.maritalMarried' },
  { value: 'Cerai', labelKey: 'register.maritalDivorced' },
];

const PATIENT_MODE_OPTIONS: Array<{ value: string; labelKey: TranslationKey }> = [
  { value: 'existing', labelKey: 'register.modeExisting' },
  { value: 'new', labelKey: 'register.modeNew' },
  { value: 'member', labelKey: 'register.modeMember' },
];

// Nilai dari PhoneInput selalu E.164; Front Desk mewajibkan nomor Indonesia.
const phoneLooksValid = (value: string): boolean => /^\+62\d{8,13}$/.test(value.trim());

/** Samakan kode tiket/antrean: tanpa spasi, huruf besar. */
const normalizeCode = (value: string): string => value.trim().toUpperCase().replace(/\s+/g, '');

/** Terima No. RM lengkap, berspasi, atau 9 digit tanpa awalan. */
const normalizeRm = (value: string): string => {
  const raw = value.trim().toUpperCase().replace(/\s+/g, '');
  if (/^\d{9}$/.test(raw)) return `RM-${raw.slice(0, 6)}-${raw.slice(6)}`;
  return raw;
};

/** Tanggal lahir ISO (YYYY-MM-DD) harus valid dan tidak di masa depan. */
const isValidBirthIso = (iso: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return false;
  }
  const today = new Date();
  const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59);
  const oldest = new Date(today.getFullYear() - 120, today.getMonth(), today.getDate());
  return date.getTime() <= endOfToday.getTime() && date.getTime() >= oldest.getTime();
};

/** Data pasien lama lengkap dipakai untuk mengunci identitas di formulir. */
const patientRecordComplete = (patient: Patient): boolean =>
  patient.name.trim().length >= 3 &&
  /^\d{16}$/.test((patient.nik ?? '').trim()) &&
  Boolean(patient.birthPlace.trim()) &&
  isValidBirthIso(patient.birthDate) &&
  (patient.sex === 'L' || patient.sex === 'P') &&
  phoneLooksValid(patient.phone) &&
  patient.address.trim().length >= 5 &&
  Boolean(patient.occupation.trim()) &&
  Boolean(patient.maritalStatus.trim());

const EMPTY_PATIENT_FORM = {
  name: '',
  phone: '',
  nik: '',
  birthPlace: '',
  birthDate: '',
  sex: '',
  address: '',
  occupation: '',
  maritalStatus: '',
};

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

function RequiredMark() {
  return (
    <span className="ml-0.5 text-danger-ink" aria-hidden="true">
      *
    </span>
  );
}

/** Penanda kecil di label untuk field yang belum valid setelah submit. */
function FieldBadge({ show, label }: { show: boolean; label?: string }) {
  const { t } = useI18n();
  if (!show) return null;
  return (
    <span className="shrink-0 rounded-sm bg-danger-bg px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-danger-ink">
      {label ?? t('register.required')}
    </span>
  );
}

/** Pesan error inline di bawah field yang gagal validasi. */
function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1.5 text-[11px] font-medium text-danger-ink">
      {message}
    </p>
  );
}

const ERROR_INPUT_CLASS = 'border-danger-ink ring-2 ring-danger-bg';

function SexField({
  value,
  onChange,
  error,
  field,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  /** Atribut data-field agar drawer bisa menggulir ke bagian ini. */
  field?: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="sm:col-span-2" data-field={field}>
      <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
        <span>
          {t('register.sexLabel')} <RequiredMark />
        </span>
        {value === 'L' || value === 'P' ? null : (
          <span className="rounded-sm bg-warn-bg px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-warn-ink">
            {t('register.sexRequired')}
          </span>
        )}
      </span>
      <div role="radiogroup" aria-label={t('register.sexAria')} className="grid grid-cols-2 gap-2">
        {SEX_OPTIONS.map((option) => {
          const selected = value === option.value;
          const Icon = option.value === 'P' ? Venus : Mars;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              className={`tap flex h-12 items-center justify-center gap-2 rounded-sm border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-70 ${
                selected
                  ? 'border-brand bg-brand text-white'
                  : error
                    ? 'border-danger-ink bg-danger-bg text-danger-ink'
                    : 'border-border bg-surface text-ink hover:bg-sand'
              }`}
            >
              <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
              {t(option.labelKey)}
            </button>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-[11px] font-medium text-danger-ink">
          {error}
        </p>
      ) : (
        <p className="mt-1.5 text-[11px] text-muted">
          {t('register.sexHint')}
        </p>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  delay,
  active,
  onClick,
}: {
  label: string;
  value: number;
  delay: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`anim-fade-up ${delay} flex flex-col items-start gap-1 rounded-md border px-3.5 py-3 text-left shadow-hairline transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
        active
          ? 'border-brand bg-sand'
          : 'border-border bg-surface hover:border-border-strong hover:bg-surface-alt'
      }`}
    >
      <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted">
        {label}
      </span>
      <span className="font-mono text-[26px] font-semibold leading-none tabular-nums text-ink">
        {value}
      </span>
    </button>
  );
}

const VISIT_KEY: Record<string, TranslationKey> = {
  Kulit: 'register.visitSkin',
  Kelamin: 'register.visitVenereology',
  Estetika: 'register.visitAesthetic',
  Resep: 'register.visitRx',
};

const visitKey = (category: string): TranslationKey =>
  VISIT_KEY[category] ?? 'register.visitSkin';

type QueueFilter = 'all' | 'waiting' | 'consulting' | 'done';

export default function RegisterView() {
  const { lang, t } = useI18n();
  const withLabels = (options: Array<{ value: string; labelKey: TranslationKey }>) =>
    options.map((option) => ({ value: option.value, label: t(option.labelKey) }));
  const visitOptions = withLabels(VISIT_OPTIONS);
  const patientModeOptions = withLabels(PATIENT_MODE_OPTIONS);
  const maritalOptions = withLabels(MARITAL_OPTIONS);
  const bookings = useStore($bookings);
  const services = useStore($services);
  const slots = useStore($slots);
  const staff = useStore($staff);
  const settings = useStore($settings);
  const todayDate = todayIso(settings.timezone);
  const clinicClosedToday = isClosedOn(settings, todayDate);
  const [omniQuery, setOmniQuery] = useState('');
  const [deepBooking, setDeepBooking] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [therapistOpen, setTherapistOpen] = useState(false);
  const [therapistMode, setTherapistMode] = useState<'new' | 'existing'>('new');
  const [therapistName, setTherapistName] = useState('');
  const [therapistPhone, setTherapistPhone] = useState('');
  const [therapistNik, setTherapistNik] = useState('');
  const [therapistAssignId, setTherapistAssignId] = useState('');
  const [therapistAssignMode, setTherapistAssignMode] = useState<'auto' | 'manual'>('auto');
  const [expandedTherapistId, setExpandedTherapistId] = useState('');
  const [therapistQuery, setTherapistQuery] = useState('');
  const [therapistPatient, setTherapistPatient] = useState<Patient | null>(null);
  const [therapistServiceId, setTherapistServiceId] = useState('');
  const [therapistDate, setTherapistDate] = useState(todayIso(settings.timezone));
  const [therapistTime, setTherapistTime] = useState('');
  const [therapistConcern, setTherapistConcern] = useState('');
  const [therapistError, setTherapistError] = useState('');
  const omniRef = useRef<HTMLInputElement>(null);

  // Deep link `view-booking`: taruh kode booking di kolom pencarian antrean.
  useEffect(() => {
    const handler = (event: Event) => {
      const intent = (event as CustomEvent<DeepLinkIntent>).detail;
      if (intent?.action === 'view-booking' && intent.params.ticketId) {
        setDeepBooking(intent.params.ticketId);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, handler);
    return () => window.removeEventListener(DEEP_LINK_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!deepBooking) return;
    setDeepBooking(null);
    setOmniQuery(deepBooking);
    setQueueFilter('all');
    omniRef.current?.focus();
  }, [deepBooking]);
  // Tombol aksi utama dipindah ke Topbar lewat portal agar sejajar dengan
  // indikator koneksi dan tidak memakan tinggi halaman.
  const [actionsHost, setActionsHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // Topbar bisa dirender ulang atau diganti oleh ClientRouter; selalu ikat
    // ulang ke wadah aksi agar tombol "Daftarkan Pasien" tidak hilang.
    const syncHost = () => {
      const next = document.getElementById('topbar-actions');
      setActionsHost((current) => (current === next ? current : next));
    };
    syncHost();
    const observer = new MutationObserver(syncHost);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  // Antrean Register terbaru di atas (DESC) agar pasien yang baru masuk langsung terlihat.
  const today = queueOf(bookings, 'today')
    .slice()
    .sort(
      (a, b) =>
        String(b.code).localeCompare(String(a.code), undefined, { numeric: true }) ||
        b.time.localeCompare(a.time),
    );
  const byFilter = today.filter((booking) => {
    if (queueFilter === 'waiting') return booking.status === 'Checked-In' || booking.status === 'Waiting Medicine';
    if (queueFilter === 'consulting') return booking.status === 'In Room';
    if (queueFilter === 'done') return booking.status === 'Completed';
    return true;
  });
  const queueTerm = searchTerm.trim().toLowerCase();
  const queue = queueTerm
    ? byFilter.filter((booking) =>
        [
          booking.code,
          booking.name,
          booking.rm ?? '',
          booking.memberNo ?? '',
          booking.serviceName ?? '',
          booking.phone,
          booking.category,
          booking.status,
          booking.time,
          dateOfBooking(booking),
        ]
          .join(' ')
          .toLowerCase()
          .includes(queueTerm),
      )
    : byFilter;
  const queuePage = usePagination(queue.length);
  const visibleQueue = queue.slice(queuePage.start, queuePage.end);

  useEffect(() => {
    setSearching(true);
    const timer = window.setTimeout(() => {
      setSearchTerm(omniQuery);
      setSearching(false);
      queuePage.setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
    // queuePage.setPage stabil dari hook pagination.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [omniQuery]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        return;
      }
      event.preventDefault();
      omniRef.current?.focus();
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  const [highlight, setHighlight] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState<string | null>(null);

  const [completeTarget, setCompleteTarget] = useState<Booking | null>(null);
  const [completeForm, setCompleteForm] = useState(EMPTY_PATIENT_FORM);
  const [completeError, setCompleteError] = useState('');
  const [completeSexError, setCompleteSexError] = useState('');
  const [completeFieldErrors, setCompleteFieldErrors] = useState<Record<string, string>>({});
  const [completeCheckIn, setCompleteCheckIn] = useState(false);
  const [rxTarget, setRxTarget] = useState<Booking | null>(null);

  const [walkOpen, setWalkOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [obatOpen, setObatOpen] = useState(false);
  const [obatName, setObatName] = useState('');
  const [obatPhone, setObatPhone] = useState('');
  const [obatError, setObatError] = useState('');
  const [obatTicket, setObatTicket] = useState<Booking | null>(null);
  const [patientMode, setPatientMode] = useState<'existing' | 'new' | 'member'>('existing');
  const [patientQuery, setPatientQuery] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [savedPatient, setSavedPatient] = useState<Patient | null>(null);
  const [generated, setGenerated] = useState<Booking | null>(null);
  const [form, setForm] = useState(EMPTY_PATIENT_FORM);
  const [previewMemberNo, setPreviewMemberNo] = useState('');

  // Default tujuan registrasi adalah Poli/Dokter; Tebus Obat hanya bila dipilih
  // eksplisit oleh petugas.
  const [walkCategory, setWalkCategory] = useState<VisitCategory | ''>('Kulit');
  const [walkConcern, setWalkConcern] = useState('');
  const [walkError, setWalkError] = useState('');
  const [walkSexError, setWalkSexError] = useState('');
  const [walkFieldErrors, setWalkFieldErrors] = useState<Record<string, string>>({});
  const [duplicateTarget, setDuplicateTarget] = useState<Patient | null>(null);
  /** Field yang gagal validasi; dipakai untuk badge dan auto-scroll. */
  const [walkInvalidFields, setWalkInvalidFields] = useState<string[]>([]);
  const patientResults = patientQuery.trim().length >= 2 ? searchPatients(patientQuery).slice(0, 5) : [];
  const activePatient = selectedPatient ?? savedPatient;
  // Begitu pasien ditemukan/dipilih, identitas dikunci; hanya tujuan kunjungan
  // dan keluhan yang masih boleh diubah petugas sebelum nomor antrean dibuat.
  const identityLocked = Boolean(activePatient) && patientRecordComplete(activePatient!);
  // Selama pasien masih di alur layanan (menunggu dokter/obat/pembayaran),
  // nomor antrean baru ditolak agar tidak ada antrean ganda.
  const activeQueue = activePatient
    ? findActiveQueue({ rm: activePatient.rm, phone: form.phone, nik: form.nik })
    : undefined;
  const queueBlocked = Boolean(activeQueue) && !generated;

  /**
   * Aturan field wajib Front Desk dalam satu tempat, dipakai untuk validasi
   * submit, status disabled tombol, dan validasi inline saat blur.
   */
  const collectPatientProblems = (
    values: typeof EMPTY_PATIENT_FORM,
    ignoreRm?: string,
  ): Array<[string, string]> => {
    const problems: Array<[string, string]> = [];
    const duplicateNik = /^\d{16}$/.test(values.nik.trim())
      ? findPatientByNik(values.nik.trim())
      : undefined;
    const duplicatePhone = phoneLooksValid(values.phone)
      ? findPatientByPhone(values.phone.trim())
      : undefined;
    if (values.name.trim().length < 3) {
      problems.push(['name', t('register.errName')]);
    }
    if (!values.birthPlace.trim()) {
      problems.push(['birthPlace', t('register.errBirthPlace')]);
    }
    if (!values.birthDate) {
      problems.push(['birthDate', t('register.errBirthDate')]);
    } else if (!isValidBirthIso(values.birthDate)) {
      problems.push(['birthDate', t('register.errBirthDateInvalid')]);
    }
    if (values.sex !== 'L' && values.sex !== 'P') {
      problems.push(['sex', t('register.errSex')]);
    }
    if (!/^\d{16}$/.test(values.nik.trim())) {
      problems.push(['nik', t('register.errNik')]);
    } else if (duplicateNik && duplicateNik.rm !== ignoreRm) {
      problems.push([
        'nik',
        t('register.errDuplicateNikHint', { name: duplicateNik.name, rm: duplicateNik.rm }),
      ]);
    }
    if (!phoneLooksValid(values.phone)) {
      problems.push(['phone', t('register.errPhone')]);
    } else if (duplicatePhone && duplicatePhone.rm !== ignoreRm) {
      problems.push([
        'phone',
        t('register.errDuplicatePhoneHint', { name: duplicatePhone.name, rm: duplicatePhone.rm }),
      ]);
    }
    if (values.address.trim().length < 5) {
      problems.push(['address', t('register.errAddress')]);
    }
    if (!values.occupation.trim()) {
      problems.push(['occupation', t('register.errOccupation')]);
    }
    if (!values.maritalStatus) {
      problems.push(['maritalStatus', t('register.errMarital')]);
    }
    return problems;
  };

  const collectVisitProblems = (): Array<[string, string]> => {
    const problems: Array<[string, string]> = [];
    if (!walkCategory) problems.push(['category', t('register.errCategory')]);
    if (!walkConcern.trim()) problems.push(['concern', t('register.errConcern')]);
    return problems;
  };

  const waiting = today.filter(
    (booking) => booking.status === 'Checked-In' || booking.status === 'Waiting Medicine',
  ).length;
  const inRoom = today.filter((booking) => booking.status === 'In Room').length;
  const completed = today.filter((booking) => booking.status === 'Completed').length;
  const availableTimes = availableSlotsOn(
    slots,
    bookings,
    todayDate,
    settings,
    walkCategory || undefined,
  );
  const autoSlot = availableTimes[0];

  const therapistServices = services.filter(
    (service) => service.active && service.handledBy === 'therapist',
  );
  const therapistResults =
    therapistQuery.trim().length >= 2 ? searchPatients(therapistQuery).slice(0, 5) : [];
  const therapistSlotTimes = (() => {
    if (!therapistDate) return [];
    const [openHour] = settings.openTime.split(':').map(Number);
    const [closeHour] = settings.closeTime.split(':').map(Number);
    const times: string[] = [];
    for (let hour = openHour; hour < closeHour; hour += 1) {
      times.push(`${String(hour).padStart(2, '0')}:00`);
    }
    return times.filter((time) => {
      if (isSlotPast(therapistDate, time, settings.timezone)) return false;
      const taken = bookings.filter(
        (booking) =>
          booking.date === therapistDate &&
          booking.time === time &&
          booking.status !== 'Completed',
      ).length;
      return taken < 4;
    });
  })();

  const auditLines = (booking: Booking): string[] => {
    const locale = lang === 'en' ? 'en-US' : 'id-ID';
    const formatWhen = (iso?: string) =>
      iso
        ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
        : '';
    const lines: string[] = [];
    const createdTime = formatWhen(booking.createdAt);
    if (booking.online || !booking.createdBy) {
      lines.push(
        createdTime
          ? t('register.auditOnlineAt', { label: t('register.auditOnline'), time: createdTime })
          : t('register.auditOnline'),
      );
    } else {
      lines.push(
        t('register.auditAt', {
          label: t('register.auditRegisteredBy'),
          name: booking.createdBy,
          time: createdTime,
        }),
      );
    }
    if (booking.verifiedAt) {
      lines.push(
        t('register.auditAt', {
          label: t('register.auditVerifiedBy'),
          name: booking.verifiedBy ?? '—',
          time: formatWhen(booking.verifiedAt),
        }),
      );
    }
    return lines;
  };

  const openTherapistBooking = () => {
    if (clinicClosedToday) {
      pushToast(t('register.closedError'), 'warning');
      return;
    }
    setTherapistMode('new');
    setTherapistName('');
    setTherapistPhone('');
    setTherapistNik('');
    setTherapistAssignMode('auto');
    setTherapistAssignId('');
    setExpandedTherapistId('');
    setTherapistQuery('');
    setTherapistPatient(null);
    setTherapistServiceId('');
    setTherapistDate(todayDate);
    setTherapistTime('');
    setTherapistConcern('');
    setTherapistError('');
    setTherapistOpen(true);
  };

  const allTherapists = staff.filter((member) => member.role === 'terapis');
  const activeTherapists = allTherapists.filter((member) => member.active !== false);
  /** Pasien aktif (belum selesai) yang sedang ditangani seorang terapis hari ini. */
  const therapistQueueOf = (memberId: string) =>
    bookings.filter(
      (booking) =>
        booking.handledBy === 'therapist' &&
        booking.therapistId === memberId &&
        booking.status !== 'Completed' &&
        dateOfBooking(booking) === todayDate,
    );
  // Otomatis: terapis aktif dengan antrean paling sedikit, lalu alfabetis.
  const autoTherapist =
    [...activeTherapists].sort(
      (a, b) =>
        therapistQueueOf(a.id).length - therapistQueueOf(b.id).length ||
        a.name.localeCompare(b.name),
    )[0] ?? null;

  const createTherapistBooking = () => {
    const service = therapistServices.find((row) => row.id === therapistServiceId);
    const assigned =
      therapistAssignMode === 'auto'
        ? autoTherapist
        : allTherapists.find((member) => member.id === therapistAssignId && member.active !== false);
    if (!assigned) {
      setTherapistError(
        therapistAssignMode === 'auto'
          ? t('register.therapistNoStaff')
          : t('register.errTherapistAssign'),
      );
      return;
    }
    if (therapistMode === 'new') {
      if (therapistName.trim().length < 3) {
        setTherapistError(t('register.errTherapistName'));
        return;
      }
      if (!phoneLooksValid(therapistPhone)) {
        setTherapistError(t('register.errTherapistPhone'));
        return;
      }
      if (therapistNik.trim() && !/^\d{16}$/.test(therapistNik.trim())) {
        setTherapistError(t('register.errTherapistNik'));
        return;
      }
    } else if (!therapistPatient) {
      setTherapistError(t('register.errSelectOld'));
      return;
    }
    if (!service) {
      setTherapistError(t('register.therapistService'));
      return;
    }
    if (isClosedOn(settings, therapistDate)) {
      setTherapistError(t('register.closedError'));
      return;
    }
    if (!therapistTime || !therapistSlotTimes.includes(therapistTime)) {
      setTherapistError(t('register.therapistNoSlots'));
      return;
    }
    const existing = therapistMode === 'existing' ? therapistPatient : null;
    const memberName = existing ? existing.name : therapistName.trim();
    const booking = createBooking({
      frontDesk: true,
      name: memberName,
      phone: existing ? existing.phone : therapistPhone,
      rm: existing?.rm,
      ...(existing
        ? { dob: existing.birthDate, sex: existing.sex || undefined }
        : { nik: therapistNik.trim() || undefined, skipPatient: true }),
      category: 'Estetika',
      concern: therapistConcern.trim() || service.name,
      day: 'today',
      date: therapistDate,
      time: therapistTime,
      online: false,
      handledBy: 'therapist',
      therapistId: assigned.id,
      therapistName: assigned.name,
      serviceId: service.id,
      serviceName: service.name,
    });
    updateBookingStatus(booking.code, 'Checked-In');
    pushToast(t('register.therapistCreated', { code: booking.code, name: memberName }));
    setTherapistOpen(false);
  };

  /**
   * Satu pintu masuk untuk hasil pencarian/scan. Data dibaca langsung dari
   * store (bukan snapshot render) agar hasil scan setelah check-in atau sync
   * real-time tidak memakai daftar booking yang basi.
   */
  const runVerify = (raw: string, fromScan = false) => {
    const clean = parseQrPayload(raw).trim();
    if (!clean) return;
    const key = normalizeCode(clean);
    const fresh = $bookings.get();
    const match = fresh.find(
      (booking) =>
        normalizeCode(booking.code) === key ||
        (booking.publicId ? normalizeCode(booking.publicId) === key : false),
    );
    if (match) {
      setHighlight(match.code);
      if (fromScan) pushToast(`Data ${match.code} ditemukan · ${match.name}.`, 'success');
      openVerification(match);
      setOmniQuery('');
      return;
    }

    const patient =
      findPatientByRm(normalizeRm(clean)) ??
      findPatientByPhone(clean) ??
      (/^\d{6,}$/.test(clean.replace(/\D/g, '')) ? findPatientByNik(clean) : undefined);
    if (patient) {
      const todayBooking = fresh.find(
        (booking) => booking.rm === patient.rm && dateOfBooking(booking) === todayDate,
      );
      setHighlight(todayBooking?.code ?? null);
      if (todayBooking) {
        if (fromScan) pushToast(`Data ${patient.rm} ditemukan · ${patient.name}.`, 'success');
        openVerification(todayBooking);
      } else {
        selectPatient(patient);
        setPatientMode('existing');
        setWalkOpen(true);
        pushToast(
          `Data ${patient.rm} ditemukan · ${patient.name}. Belum ada antrean hari ini.`,
          'info',
        );
      }
      setOmniQuery('');
      return;
    }

    setHighlight(null);
    pushToast(t('register.notFound', { code: key }), 'error');
  };

  /** Buka drawer verifikasi yang sesuai dengan status booking. */
  const openVerification = (booking: Booking) => {
    if (booking.category === 'Resep') {
      setRxTarget(booking);
      return;
    }
    if (booking.profileIncomplete || booking.status === 'Booked') {
      openCompleteProfile(booking, { checkIn: booking.status === 'Booked' });
      return;
    }
    pushToast(
      `${booking.code} · ${booking.name} sudah pernah dipindai (${scanStatusLabel(booking.status)}).`,
      'warning',
    );
  };

  const submitOmni = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const value = omniQuery.trim();
    if (!value) return;
    runVerify(value);
  };

  const changeOmni = (value: string) => {
    setOmniQuery(value);
    // Pemindai QR mengetik payload utuh (TVS|… / KODE|…); langsung arahkan
    // ke alur verifikasi yang sama tanpa menunggu Enter.
    if (/KODE\|/i.test(value) || /^TVS\|/i.test(value.trim())) {
      const code = parseQrPayload(value);
      if (code) {
        runVerify(value);
        setOmniQuery('');
      }
    }
  };

  const openCompleteProfile = (booking: Booking, options?: { checkIn?: boolean }) => {
    if (booking.category === 'Resep') {
      setRxTarget(booking);
      return;
    }
    const patient = booking.rm ? findPatientByRm(booking.rm) : undefined;
    setCompleteTarget(booking);
    setCompleteCheckIn(options?.checkIn ?? false);
    setCompleteForm({
      name: patient?.name ?? booking.name,
      phone: patient?.phone ?? booking.phone,
      nik: patient?.nik ?? booking.nik ?? '',
      birthPlace: patient?.birthPlace ?? '',
      birthDate: patient?.birthDate ?? booking.dob ?? '',
      sex:
        patient?.sex ??
        (booking.gender === 'Perempuan' ? 'P' : booking.gender === 'Laki-laki' ? 'L' : ''),
      address: patient?.address ?? '',
      occupation: patient?.occupation ?? '',
      maritalStatus: patient?.maritalStatus ?? '',
    });
    setCompleteError('');
    setCompleteSexError('');
    setCompleteFieldErrors({});
  };

  const checkInBooking = (booking: Booking) => {
    if (booking.profileIncomplete && booking.category !== 'Resep') {
      openCompleteProfile(booking, { checkIn: true });
      return;
    }
    if (booking.status !== 'Booked') return;
    updateBookingStatus(booking.code, 'Checked-In');
    pushToast(`${booking.code} check-in.`);
    setHighlight(booking.code);
  };

  const setCompleteField = (key: keyof typeof completeForm, value: string) => {
    setCompleteForm((current) => ({ ...current, [key]: value }));
    if (key === 'sex') setCompleteSexError('');
    setCompleteError('');
    setCompleteFieldErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const completeProblems = completeTarget
    ? collectPatientProblems(completeForm, completeTarget.rm)
    : [];
  const completeFormValid = Boolean(completeTarget) && completeProblems.length === 0;

  /** Validasi inline field verifikasi/check-in saat pengguna meninggalkan field. */
  const touchCompleteField = (field: string, override?: Partial<typeof completeForm>) => {
    if (!completeTarget) return;
    const values = override ? { ...completeForm, ...override } : completeForm;
    const message =
      collectPatientProblems(values, completeTarget.rm).find(([name]) => name === field)?.[1] ?? '';
    setCompleteFieldErrors((current) => {
      const next = { ...current };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  };

  const saveCompleteProfile = () => {
    if (!completeTarget) return;
    setCompleteSexError('');
    const problems = collectPatientProblems(completeForm, completeTarget.rm);
    if (problems.length > 0) {
      const [firstField, firstMessage] = problems[0];
      setCompleteFieldErrors(Object.fromEntries(problems));
      setCompleteSexError(
        firstField === 'sex' ? firstMessage : problems.find(([field]) => field === 'sex')?.[1] ?? '',
      );
      setCompleteError('');
      scrollDrawerField(firstField);
      return;
    }
    setCompleteFieldErrors({});
    setCompleteError('');
    const details: NewPatientInput = {
      frontDesk: true,
      name: completeForm.name.trim(),
      phone: completeForm.phone.trim(),
      nik: completeForm.nik,
      birthPlace: completeForm.birthPlace,
      birthDate: completeForm.birthDate,
      sex: completeForm.sex === 'L' || completeForm.sex === 'P' ? completeForm.sex : undefined,
      address: completeForm.address,
      occupation: completeForm.occupation,
      maritalStatus: completeForm.maritalStatus,
    };
    // Booking online bisa membawa No. RM yang belum tersinkron ke daftar
    // pasien di perangkat ini. Selesaikan lewat identitas booking (RM, HP,
    // NIK), lalu perbarui pasien yang ada atau buat catatan baru — jangan
    // gagal dengan "Data pasien tidak ditemukan" saat petugas sedang
    // melengkapi data.
    const existingPatient =
      (completeTarget.rm ? findPatientByRm(completeTarget.rm) : undefined) ??
      findPatientByPhone(completeForm.phone.trim()) ??
      findPatientByNik(completeForm.nik.trim());
    const patient = existingPatient
      ? updatePatient(existingPatient.rm, details, { frontDesk: true })
      : addPatient(details);
    if (!patient) {
      setCompleteError(t('register.errPatientNotFound'));
      return;
    }
    completeBookingProfile(completeTarget.code, {
      rm: patient.rm,
      name: patient.name,
      phone: patient.phone,
      dob: completeForm.birthDate || undefined,
      nik: completeForm.nik || undefined,
      gender:
        completeForm.sex === 'P' ? 'Perempuan' : completeForm.sex === 'L' ? 'Laki-laki' : undefined,
      status: completeCheckIn ? 'Checked-In' : undefined,
    });
    if (completeCheckIn) {
      pushToast(`Data ${completeTarget.code} terverifikasi · pasien check-in.`);
    } else {
      pushToast(`Data ${completeTarget.code} dilengkapi.`);
    }
    setCompleteTarget(null);
    setCompleteCheckIn(false);
    setCompleteError('');
    setCompleteSexError('');
    setCompleteFieldErrors({});
  };

  const setField = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    // Pesan validasi hanya berlaku sampai field diperbaiki; jangan biarkan
    // alert lama menempel saat pengguna melanjutkan pengisian.
    setWalkError('');
    setDuplicateTarget(null);
    if (key === 'sex') setWalkSexError('');
    if (walkInvalidFields.includes(key)) {
      setWalkInvalidFields((current) => current.filter((field) => field !== key));
    }
    setWalkFieldErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  /** Gulir drawer ke field yang gagal validasi, lalu fokuskan kontrolnya. */
  const scrollDrawerField = (field: string) => {
    requestAnimationFrame(() => {
      const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
      const dialog = dialogs[dialogs.length - 1];
      const scope = dialog?.querySelector('.scroll-slim');
      const target = scope?.querySelector<HTMLElement>(`[data-field="${field}"]`);
      if (!target) return;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target
        .querySelector<HTMLElement>('input, textarea, select, button, [role="radio"]')
        ?.focus({ preventScroll: true });
    });
  };

  const failWalkFields = (problems: Array<[field: string, message: string]>): false => {
    if (problems.length === 0) return false;
    const [firstField, firstMessage] = problems[0];
    setWalkError(firstField === 'sex' ? '' : firstMessage);
    setWalkSexError(
      firstField === 'sex' ? firstMessage : problems.find(([field]) => field === 'sex')?.[1] ?? '',
    );
    setWalkInvalidFields(problems.map(([field]) => field));
    setWalkFieldErrors(Object.fromEntries(problems));
    scrollDrawerField(firstField);
    return false;
  };

  const resetPatientDraft = () => {
    setSelectedPatient(null);
    setSavedPatient(null);
    setGenerated(null);
    setPatientQuery('');
    setForm(EMPTY_PATIENT_FORM);
    setPreviewMemberNo('');
    setDuplicateTarget(null);
  };

  const switchMode = (mode: string) => {
    setPatientMode(mode === 'new' ? 'new' : mode === 'member' ? 'member' : 'existing');
    resetPatientDraft();
    if (mode === 'member') setPreviewMemberNo(nextMemberNumber());
    setWalkError('');
    setWalkSexError('');
    setWalkInvalidFields([]);
    setWalkFieldErrors({});
  };

  const selectPatient = (patient: Patient) => {
    setSelectedPatient(patient);
    setPatientQuery('');
    setForm({
      name: patient.name,
      phone: patient.phone,
      nik: patient.nik ?? '',
      birthPlace: patient.birthPlace,
      birthDate: patient.birthDate,
      sex: patient.sex,
      address: patient.address,
      occupation: patient.occupation,
      maritalStatus: patient.maritalStatus,
    });
    setGenerated(null);
    setWalkError('');
  };

  const closeDrawer = () => {
    setWalkOpen(false);
    resetPatientDraft();
    setWalkConcern('');
    setWalkCategory('Kulit');
    setWalkError('');
    setWalkSexError('');
    setWalkInvalidFields([]);
    setWalkFieldErrors({});
  };

  const readForm = (): NewPatientInput => ({
    frontDesk: true,
    name: form.name.trim(),
    phone: form.phone.trim(),
    nik: form.nik,
    birthPlace: form.birthPlace,
    birthDate: form.birthDate,
    sex: form.sex === 'L' || form.sex === 'P' ? form.sex : undefined,
    address: form.address,
    occupation: form.occupation,
    maritalStatus: form.maritalStatus,
  });

  const validatePatient = (): boolean => {
    // Kumpulkan semua masalah sekaligus agar setiap field kosong langsung
    // mendapat badge, lalu drawer menggulir ke field pertama yang bermasalah.
    setWalkSexError('');
    const problems = collectPatientProblems(form, activePatient?.rm);
    const duplicateNik = /^\d{16}$/.test(form.nik.trim())
      ? findPatientByNik(form.nik.trim())
      : undefined;
    const duplicatePhone = phoneLooksValid(form.phone)
      ? findPatientByPhone(form.phone.trim())
      : undefined;
    const duplicate =
      (duplicateNik && duplicateNik.rm !== activePatient?.rm ? duplicateNik : undefined) ??
      (duplicatePhone && duplicatePhone.rm !== activePatient?.rm ? duplicatePhone : undefined) ??
      null;
    setDuplicateTarget(duplicate);
    if (problems.length > 0) return failWalkFields(problems);
    setWalkInvalidFields([]);
    setWalkFieldErrors({});
    return true;
  };

  const validateVisit = (): boolean => {
    if (!validatePatient()) return false;
    const problems = collectVisitProblems();
    if (problems.length > 0) return failWalkFields(problems);
    setWalkInvalidFields([]);
    setWalkFieldErrors({});
    return true;
  };

  const walkPatientProblems = collectPatientProblems(form, activePatient?.rm);
  const walkVisitProblems = collectVisitProblems();
  const walkPatientValid = walkPatientProblems.length === 0;
  const walkVisitValid = walkVisitProblems.length === 0;
  const walkFormValid = walkPatientValid && walkVisitValid;

  /** Tampilkan error inline pada field yang ditinggalkan tanpa menggulir drawer. */
  const touchWalkField = (field: string, override?: Partial<typeof form>) => {
    const values = override ? { ...form, ...override } : form;
    const problems = [...collectPatientProblems(values, activePatient?.rm), ...collectVisitProblems()];
    const message = problems.find(([name]) => name === field)?.[1] ?? '';
    setWalkFieldErrors((current) => {
      const next = { ...current };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
    setWalkInvalidFields((current) =>
      message
        ? current.includes(field)
          ? current
          : [...current, field]
        : current.filter((name) => name !== field),
    );
  };

  const openWalkIn = () => {
    if (clinicClosedToday) {
      pushToast(t('register.closedError'), 'warning');
      return;
    }
    setWalkCategory('Kulit');
    setWalkOpen(true);
  };

  const scrollDrawerTop = () => {
    requestAnimationFrame(() => {
      document.querySelector('[role="dialog"] .scroll-slim')?.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const saveNewPatient = () => {
    if (clinicClosedToday) {
      setWalkError(t('register.closedError'));
      return;
    }
    if (!validateVisit()) return;
    const patient = addPatient({
      ...readForm(),
      member: patientMode === 'member',
      memberNo: patientMode === 'member' ? previewMemberNo : undefined,
    });
    setSavedPatient(patient);
    setWalkError('');
    pushToast(`${patient.memberNo ?? patient.rm} tersimpan. Lanjut ambil nomor antrean atau cukup simpan.`);
    scrollDrawerTop();
  };

  const openDuplicatePatient = () => {
    const target = duplicateTarget;
    if (!target) return;
    setPatientMode('existing');
    setSelectedPatient(target);
    setSavedPatient(null);
    setGenerated(null);
    setPatientQuery('');
    setPreviewMemberNo('');
    setForm({
      name: target.name,
      phone: target.phone,
      nik: target.nik ?? '',
      birthPlace: target.birthPlace,
      birthDate: target.birthDate,
      sex: target.sex,
      address: target.address,
      occupation: target.occupation,
      maritalStatus: target.maritalStatus,
    });
    setWalkError('');
    setWalkSexError('');
    setWalkInvalidFields([]);
    setWalkFieldErrors({});
    setDuplicateTarget(null);
    scrollDrawerTop();
    pushToast(`Data pasien ${target.name} (${target.rm}) dibuka.`, 'info');
  };

  const generateQueue = () => {
    if (clinicClosedToday) {
      setWalkError(t('register.closedError'));
      return;
    }
    const base = activePatient;
    if (!base) {
      setWalkError(t('register.errSelectOld'));
      return;
    }
    if (activeQueue) {
      pushToast(t('register.activeQueueBlocked'), 'error');
      return;
    }
    if (!validateVisit()) return;
    if (!autoSlot) {
      setWalkError(t('register.errAllSlotsBooked'));
      return;
    }
    const details = readForm();
    const patient = updatePatient(base.rm, details, { frontDesk: true }) ?? base;
    const booking = createBooking({
      frontDesk: true,
      name: details.name,
      phone: details.phone,
      rm: patient.rm,
      dob: details.birthDate || undefined,
      sex: details.sex,
      category: walkCategory as VisitCategory,
      concern: walkConcern,
      day: 'today',
      time: autoSlot,
      online: false,
    });
    // Registrasi dari meja front desk langsung check-in: pasien tidak perlu
    // melakukan check-in manual setelah menerima nomor antrean.
    updateBookingStatus(booking.code, 'Checked-In');
    const checkedIn = $bookings.get().find((row) => row.code === booking.code) ?? booking;
    setSelectedPatient(patient);
    setGenerated(checkedIn);
    pushToast(`${booking.code} dibuat untuk ${patient.name} (${patient.rm}) dan sudah check-in.`);
  };

  /**
   * Tebus obat mandiri: hanya nomor antrean, tanpa No. RM dan tanpa rekam
   * medis. Pasien langsung check-in agar masuk antrean apotek.
   */
  const submitObatMandiri = () => {
    if (clinicClosedToday) {
      setObatError(t('register.closedError'));
      return;
    }
    if (obatName.trim().length < 3) {
      setObatError(t('register.errObatName'));
      return;
    }
    if (!phoneLooksValid(obatPhone)) {
      setObatError(t('register.errObatPhone'));
      return;
    }
    if (!autoSlot) {
      setObatError(t('register.errAllSlotsBooked'));
      return;
    }
    const booking = createBooking({
      name: obatName.trim(),
      phone: obatPhone.trim(),
      category: 'Resep',
      day: 'today',
      time: autoSlot,
      online: false,
      skipPatient: true,
    });
    updateBookingStatus(booking.code, 'Checked-In');
    setObatTicket({ ...booking, status: 'Checked-In' });
    setObatName('');
    setObatPhone('');
    setObatError('');
    pushToast(t('register.walkInCreated', { code: booking.code }));
  };

  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const actionButtons = (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={openWalkIn}
        disabled={clinicClosedToday}
        className="btn btn-secondary btn-sm disabled:cursor-not-allowed disabled:opacity-50"
        title={clinicClosedToday ? t('register.closedButtonHint') : t('register.takeQueue')}
      >
        <Ticket size={14} strokeWidth={1.8} aria-hidden="true" />
        <span className="hidden xl:inline">{t('register.takeQueue')}</span>
      </button>
      <button
        type="button"
        onClick={openTherapistBooking}
        disabled={clinicClosedToday}
        className="btn btn-secondary btn-sm disabled:cursor-not-allowed disabled:opacity-50"
        title={clinicClosedToday ? t('register.closedButtonHint') : t('register.therapistBooking')}
      >
        <CalendarClock size={14} strokeWidth={1.8} aria-hidden="true" />
        <span className="hidden xl:inline">{t('register.therapistBooking')}</span>
      </button>
      <button
        type="button"
        onClick={() => setScanOpen(true)}
        className="btn btn-secondary btn-sm"
        title={t('register.scanQr')}
      >
        <ScanLine size={14} strokeWidth={1.8} aria-hidden="true" />
        <span className="hidden xl:inline">{t('register.scanQr')}</span>
      </button>
      <button
        type="button"
        onClick={openWalkIn}
        disabled={clinicClosedToday}
        className="btn btn-primary btn-sm disabled:cursor-not-allowed disabled:opacity-50"
        title={clinicClosedToday ? t('register.closedButtonHint') : t('register.addPatient')}
      >
        <UserPlus size={14} strokeWidth={1.8} aria-hidden="true" />
        <span className="hidden xl:inline">{t('register.addPatient')}</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-5">
      {actionsHost && actionsHost.isConnected
        ? createPortal(actionButtons, actionsHost)
        : <div className="flex justify-end">{actionButtons}</div>}

      {clinicClosedToday && (
        <div
          role="status"
          className="anim-fade-up flex items-start gap-2 rounded-md border border-warn-ink/30 bg-warn-bg px-3 py-2.5 text-[12px] leading-relaxed text-warn-ink"
        >
          <AlertTriangle size={15} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('register.closedBanner')}</span>
        </div>
      )}

      <section aria-label={t('register.flowTitle')} className="rounded-md border border-border bg-surface p-3 shadow-hairline">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          {t('register.flowTitle')}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={openWalkIn}
            disabled={clinicClosedToday}
            className="tap flex items-center gap-3 rounded-md border border-border bg-surface-alt px-3 py-2.5 text-left transition-colors hover:border-brand hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand">
              <Stethoscope size={17} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-ink">{t('register.flowDoctor')}</span>
              <span className="block text-[11px] text-muted">{t('register.flowDoctorHint')}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={openTherapistBooking}
            disabled={clinicClosedToday}
            className="tap flex items-center gap-3 rounded-md border border-border bg-surface-alt px-3 py-2.5 text-left transition-colors hover:border-brand hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand">
              <Sparkles size={17} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-ink">{t('register.flowTherapist')}</span>
              <span className="block text-[11px] text-muted">{t('register.flowTherapistHint')}</span>
            </span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi
          label={t('register.kpiWaiting')}
          value={waiting}
          delay="anim-delay-1"
          active={queueFilter === 'waiting'}
          onClick={() => {
            setQueueFilter('waiting');
            queuePage.setPage(1);
          }}
        />
        <Kpi
          label={t('register.kpiConsulting')}
          value={inRoom}
          delay="anim-delay-2"
          active={queueFilter === 'consulting'}
          onClick={() => {
            setQueueFilter('consulting');
            queuePage.setPage(1);
          }}
        />
        <Kpi
          label={t('register.kpiDone')}
          value={completed}
          delay="anim-delay-3"
          active={queueFilter === 'done'}
          onClick={() => {
            setQueueFilter('done');
            queuePage.setPage(1);
          }}
        />
        <Kpi
          label={t('register.kpiTotal')}
          value={today.length}
          delay="anim-delay-4"
          active={queueFilter === 'all'}
          onClick={() => {
            setQueueFilter('all');
            queuePage.setPage(1);
          }}
        />
      </div>

      <form
        onSubmit={submitOmni}
        className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <ListOrdered size={15} strokeWidth={1.8} aria-hidden="true" />
            {t('register.queueTitle')}
            <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
              {t('register.patientCount', { count: queue.length })}
            </span>
            <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] text-muted">
              {t('queue.sortNewest')}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={clinicClosedToday}
              title={clinicClosedToday ? t('register.closedButtonHint') : undefined}
              onClick={() => {
                setObatName('');
                setObatPhone('');
                setObatError('');
                setObatTicket(null);
                setObatOpen(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FlaskConical size={12} strokeWidth={1.8} aria-hidden="true" />
              {t('register.rxWalkIn')}
            </button>
            <RefreshButton />
          </div>
        </div>

        <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-[420px]">
            <Search
              size={15}
              strokeWidth={1.6}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              ref={omniRef}
              value={omniQuery}
              onChange={(event) => changeOmni(event.target.value)}
              placeholder={t('register.searchPlaceholder')}
              aria-label={t('register.searchAria')}
              autoComplete="off"
              className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-16 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
            <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
              {searching && (
                <span
                  className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-border border-t-brand"
                  aria-label={t('register.searching')}
                />
              )}
              {omniQuery && (
                <button
                  type="button"
                  onClick={() => setOmniQuery('')}
                  aria-label={t('register.clearSearch')}
                  className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface-alt hover:text-ink"
                >
                  <X size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <div
            role="tablist"
            aria-label={t('register.filterAria')}
            className="flex flex-wrap items-center gap-1"
          >
            {([
              ['all', 'register.filterAll'],
              ['waiting', 'register.filterWaiting'],
              ['consulting', 'register.filterConsulting'],
              ['done', 'register.filterDone'],
            ] as Array<[QueueFilter, TranslationKey]>).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={queueFilter === key}
                onClick={() => {
                  setQueueFilter(key);
                  queuePage.setPage(1);
                }}
                className={`h-8 rounded-sm border px-2.5 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand ${
                  queueFilter === key
                    ? 'border-brand bg-sand text-sand-ink'
                    : 'border-border bg-surface text-ink hover:bg-surface-alt'
                }`}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-1.5 text-[11px] text-muted">
          <span>{t('register.searchHint')}</span>
        </div>
        <div className="scroll-slim hidden overflow-x-auto md:block">
        <table className="w-full min-w-[980px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-ink">
              <th className="whitespace-nowrap px-4 py-3 font-semibold">{t('register.tableQueueId')}</th>
              <th className="px-4 py-3 font-semibold">{t('register.tablePatient')}</th>
              <th className="px-4 py-3 font-semibold">{t('register.tablePhone')}</th>
              <th className="whitespace-nowrap px-4 py-3 font-semibold">{t('register.tableVisit')}</th>
              <th className="px-4 py-3 font-semibold">{t('register.tableTime')}</th>
              <th className="px-4 py-3 font-semibold">{t('register.tableStatus')}</th>
              <th className="px-4 py-3 text-right font-semibold">{t('register.tableActions')}</th>
            </tr>
          </thead>
          <tbody>
            {queue.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-[12px] text-muted">
                  {today.length === 0 ? t('register.noQueueToday') : t('register.emptyNoMatch')}
                </td>
              </tr>
            )}
            {visibleQueue.map((booking) => {
              const isHighlighted = highlight === booking.code;
              const stage = stageOf(booking);
              return (
                <tr
                  key={booking.code}
                  className={`border-b border-border transition-colors last:border-b-0 hover:bg-surface-alt ${
                    isHighlighted ? 'bg-sand' : ''
                  } ${booking.status === 'Completed' ? 'opacity-70' : ''}`}
                >
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-ink">{booking.code}</td>
                  <td className="px-4 py-3">
                    <span className="block font-semibold text-[13px] text-ink">{booking.name}</span>
                    <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-muted">
                      {booking.handledBy === 'therapist'
                        ? `${t('terapis.colMemberId')}: ${booking.memberNo ?? '—'}`
                        : `${t('register.labelRm')}: ${booking.rm ?? '—'}`}
                    </span>
                    {auditLines(booking).map((line) => (
                      <span key={line} className="mt-0.5 block text-[10px] text-muted">
                        {line}
                      </span>
                    ))}
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-ink">{booking.phone}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-sm border border-border bg-bg px-2 py-0.5 text-[11px] text-ink">
                      {booking.handledBy === 'therapist'
                        ? t('booking.serviceTherapistBadge')
                        : t(visitKey(booking.category))}
                    </span>
                    {booking.handledBy === 'therapist' && booking.serviceName && (
                      <span className="mt-1 block text-[10px] text-muted">{booking.serviceName}</span>
                    )}
                    {booking.handledBy === 'therapist' && booking.therapistName && (
                      <span className="mt-0.5 block text-[10px] text-muted">
                        {t('register.therapistAssigned', { name: booking.therapistName })}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-ink">{booking.time}</td>
                  <td className="px-4 py-3">
                    <span
                      title={t(stage.labelKey)}
                      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[11px] font-medium ${stage.tone}`}
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                      {t(stage.labelKey)}
                    </span>
                    {booking.profileIncomplete && booking.category !== 'Resep' && (
                      <span className="mt-1 block rounded-sm bg-warn-bg px-1.5 py-0.5 text-center text-[9px] font-medium uppercase tracking-[0.05em] text-warn-ink">
                        {t('register.profileIncomplete')}
                      </span>
                    )}
                    {booking.category === 'Resep' && (
                      <span
                        className={`mt-1 block rounded-sm px-1.5 py-0.5 text-center text-[9px] font-medium uppercase tracking-[0.05em] ${
                          booking.prescriptionVerified
                            ? 'bg-ok-bg text-ok-ink'
                            : 'bg-warn-bg text-warn-ink'
                        }`}
                      >
                        {booking.prescriptionVerified ? t('register.rxAtPharmacy') : t('register.rxCheck')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      {booking.category === 'Resep' && (
                        <button
                          type="button"
                          onClick={() => setRxTarget(booking)}
                          className="inline-flex h-9 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                        >
                          <FileImage size={12} strokeWidth={1.8} aria-hidden="true" />
                          {t('register.viewRx')}
                        </button>
                      )}
                      {booking.status === 'Booked' && booking.category === 'Resep' && !booking.prescriptionVerified && (
                        <button
                          type="button"
                          onClick={() => setRxTarget(booking)}
                          className="h-9 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover"
                        >
                          {t('register.verifyRx')}
                        </button>
                      )}
                      {booking.status === 'Booked' && booking.category !== 'Resep' && (
                        <button
                          type="button"
                          onClick={() => checkInBooking(booking)}
                          className="h-8 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                        >
                          <span className="inline-flex items-center gap-1">
                            <Check size={11} strokeWidth={2.2} aria-hidden="true" />
                            {t('register.verifyBooking')}
                          </span>
                        </button>
                      )}
                      {booking.status === 'In Room' && (
                        <span className="text-[11px] text-muted">{t('status.inRoom')}</span>
                      )}
                      {booking.status === 'Completed' && (
                        <span className="text-[11px] text-muted">{t('status.completed')}</span>
                      )}
                      <WhatsAppActions
                        compact
                        phone={booking.phone}
                        name={booking.name}
                        defaultTemplate="ticket"
                        vars={{
                          ticketId: booking.publicId ?? booking.code,
                          queueNumber: booking.code,
                          date: formatDmy(dateOfBooking(booking)),
                          time: booking.time,
                          serviceName: booking.serviceName ?? t(visitKey(booking.category)),
                          doctor: settings.doctorName || DOCTOR.name,
                        }}
                      />
                      {booking.status !== 'Completed' &&
                        (confirmCode === booking.code ? (
                          <span className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                cancelBooking(booking.code);
                                setConfirmCode(null);
                                pushToast(t('register.cancelDone', { code: booking.code }));
                              }}
                              className="h-9 rounded-sm bg-danger-bg px-2.5 text-[11px] font-medium text-danger-ink hover:opacity-80"
                            >
                              {t('register.confirmYes')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCode(null)}
                              className="h-7 rounded-sm px-2 text-[11px] text-muted hover:text-ink"
                            >
                              {t('register.confirmNo')}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmCode(booking.code)}
                            className="inline-flex h-8 items-center gap-1 rounded-sm px-2 text-[11px] font-medium text-ink hover:bg-danger-bg hover:text-danger-ink"
                          >
                            <X size={11} strokeWidth={2} aria-hidden="true" />
                            {t('register.cancel')}
                          </button>
                        ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>

        <ul className="space-y-2 px-3 py-3 md:hidden">
          {queue.length === 0 && (
            <li className="rounded-md border border-dashed border-border bg-surface px-4 py-8 text-center text-[12px] text-muted">
              {today.length === 0 ? t('register.noQueueToday') : t('register.emptyNoMatch')}
            </li>
          )}
          {visibleQueue.map((booking) => {
            const stage = stageOf(booking);
            return (
              <li
                key={booking.code}
                className={`anim-fade-up rounded-md border bg-surface p-3 shadow-hairline ${
                  highlight === booking.code ? 'border-brand' : 'border-border'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] tabular-nums text-ink">{booking.code}</span>
                  <div className="flex items-center gap-1.5">
                    {booking.profileIncomplete && booking.category !== 'Resep' && (
                      <span className="rounded-sm bg-warn-bg px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.05em] text-warn-ink">
                        {t('register.profileIncomplete')}
                      </span>
                    )}
                    {booking.category === 'Resep' && (
                      <span
                        className={`rounded-sm px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.05em] ${
                          booking.prescriptionVerified
                            ? 'bg-ok-bg text-ok-ink'
                            : 'bg-warn-bg text-warn-ink'
                        }`}
                      >
                        {booking.prescriptionVerified ? t('register.rxAtPharmacy') : t('register.rxCheck')}
                      </span>
                    )}
                    <span
                      title={t(stage.labelKey)}
                      className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[11px] font-medium ${stage.tone}`}
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                      {t(stage.labelKey)}
                    </span>
                  </div>
                </div>
                <div className="mt-1.5">
                  <span className="block font-semibold text-[13px] text-ink">{booking.name}</span>
                  <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-muted">
                    {booking.handledBy === 'therapist'
                      ? `${t('terapis.colMemberId')}: ${booking.memberNo ?? '—'}`
                      : `${t('register.labelRm')}: ${booking.rm ?? '—'}`}
                  </span>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
                  <span className="font-mono tabular-nums">{booking.phone}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {booking.handledBy === 'therapist'
                      ? t('booking.serviceTherapistBadge')
                      : t(visitKey(booking.category))}
                    {booking.handledBy === 'therapist' && booking.serviceName
                      ? ` · ${booking.serviceName}`
                      : ''}
                    {booking.handledBy === 'therapist' && booking.therapistName
                      ? ` · ${t('register.therapistAssigned', { name: booking.therapistName })}`
                      : ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{booking.time}</span>
                </p>
                {auditLines(booking).map((line) => (
                  <p key={line} className="mt-0.5 text-[10px] text-muted">
                    {line}
                  </p>
                ))}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                  {booking.category === 'Resep' && (
                    <button
                      type="button"
                      onClick={() => setRxTarget(booking)}
                      className="inline-flex h-9 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      <FileImage size={12} strokeWidth={1.8} aria-hidden="true" />
                      {t('register.viewRx')}
                    </button>
                  )}
                  {booking.status === 'Booked' && booking.category === 'Resep' && !booking.prescriptionVerified && (
                    <button
                      type="button"
                      onClick={() => setRxTarget(booking)}
                      className="h-9 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover"
                    >
                      {t('register.verifyRx')}
                    </button>
                  )}
                  {booking.status === 'Booked' && booking.category !== 'Resep' && (
                    <button
                      type="button"
                      onClick={() => checkInBooking(booking)}
                      className="h-9 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                    >
                      {t('register.verifyBooking')}
                    </button>
                  )}
                  {booking.status === 'In Room' && (
                    <span className="text-[11px] text-muted">{t('status.inRoom')}</span>
                  )}
                  {booking.status === 'Completed' && <span className="text-[11px] text-muted">{t('status.completed')}</span>}
                  <WhatsAppActions
                    compact
                    phone={booking.phone}
                    name={booking.name}
                    defaultTemplate="ticket"
                    vars={{
                      ticketId: booking.publicId ?? booking.code,
                      queueNumber: booking.code,
                      date: formatDmy(dateOfBooking(booking)),
                      time: booking.time,
                      serviceName: booking.serviceName ?? t(visitKey(booking.category)),
                      doctor: settings.doctorName || DOCTOR.name,
                    }}
                  />
                  {booking.status !== 'Completed' &&
                    (confirmCode === booking.code ? (
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            cancelBooking(booking.code);
                            setConfirmCode(null);
                            pushToast(`${booking.code} dibatalkan.`);
                          }}
                          className="h-9 rounded-sm bg-danger-bg px-2.5 text-[11px] font-medium text-danger-ink"
                        >
                          {t('register.confirmYes')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCode(null)}
                          className="h-7 rounded-sm px-2 text-[11px] text-muted"
                        >
                          {t('register.confirmNo')}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmCode(booking.code)}
                        className="h-8 rounded-sm px-2 text-[11px] font-medium text-ink hover:bg-danger-bg hover:text-danger-ink"
                      >
                        {t('register.cancel')}
                      </button>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
        <TablePagination
          page={queuePage.page}
          pageCount={queuePage.pageCount}
          start={queuePage.start}
          end={queuePage.end}
          total={queue.length}
          onPageChange={queuePage.setPage}
          noun="antrean"
        />
      </form>

      <Drawer
        open={walkOpen}
        onClose={closeDrawer}
        eyebrow={t('register.eyebrow')}
        title={patientMode === 'member' ? t('register.titleMember') : t('register.titlePatient')}
        widthClass="sm:w-[520px]"
        footer={
          generated ? (
            <button
              type="button"
              onClick={closeDrawer}
              className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              {t('register.finish')}
            </button>
          ) : (patientMode === 'new' || patientMode === 'member') && savedPatient ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={closeDrawer}
                className="h-10 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                {t('register.saveOnly')}
              </button>
              <button
                type="button"
                onClick={generateQueue}
                disabled={clinicClosedToday || queueBlocked || !walkPatientValid || !walkVisitValid}
                className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('register.continueQueue')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={patientMode === 'new' || patientMode === 'member' ? saveNewPatient : generateQueue}
              disabled={
                clinicClosedToday ||
                (patientMode === 'existing' && !selectedPatient) ||
                queueBlocked ||
                !walkFormValid
              }
              className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50"
            >
              {patientMode === 'member'
                ? t('register.saveMember')
                : patientMode === 'new'
                  ? t('register.savePatient')
                  : t('register.generateQueue')}
            </button>
          )
        }
      >
        <div className="space-y-4">
          {generated ? (
            <>
              <div className="rounded-md border border-brand bg-sand p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-sand-ink">{t('register.queueNumber')}</p>
                <p className="mt-1 font-mono text-[30px] font-semibold leading-none tabular-nums text-ink">
                  {generated.code}
                </p>
                <p className="mt-2 text-[13px] font-medium text-ink">{generated.name}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border pt-2 text-[11px] sm:grid-cols-4">
                  <div>
                    <dt className="text-muted">
                      {generated.rm?.startsWith('MB-') ? t('register.memberNo') : t('register.labelRm')}
                    </dt>
                    <dd className="truncate font-mono tabular-nums text-ink">{generated.rm}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t('register.date')}</dt>
                    <dd className="text-ink">{t('common.today')}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t('register.time')}</dt>
                    <dd className="font-mono tabular-nums text-ink">{generated.time}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{t('register.purpose')}</dt>
                    <dd className="truncate text-ink">{t(visitKey(generated.category))}</dd>
                  </div>
                </dl>
              </div>
              <p className="flex items-start gap-1.5 rounded-sm border border-border bg-surface p-3 text-[12px] leading-relaxed text-ink">
                <CheckCircle2 size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
                {t('register.savedQueue')}
              </p>
            </>
          ) : (
            <>
              {clinicClosedToday && (
                <p
                  role="alert"
                  className="rounded-sm border border-warn-ink/30 bg-warn-bg px-3 py-2 text-[12px] leading-relaxed text-warn-ink"
                >
                  {t('register.closedError')}
                </p>
              )}
              {queueBlocked && (
                <p
                  role="alert"
                  className="rounded-sm border border-warn-ink/30 bg-warn-bg px-3 py-2 text-[12px] leading-relaxed text-warn-ink"
                >
                  {t('register.activeQueueBlocked')}{' '}
                  <span className="font-mono tabular-nums">{activeQueue?.code}</span>
                  {activeQueue ? ` · ${t('register.activeQueueDetail')}` : ''}
                </p>
              )}
              <Segmented
                ariaLabel={t('register.patientTypeAria')}
                value={patientMode}
                onChange={switchMode}
                options={patientModeOptions}
                className="w-full"
              />
              {patientMode === 'existing' && (
          <div className="rounded-md border border-border bg-surface-alt p-3">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('register.searchOld')}
              </span>
              <div className="relative mt-2">
                <Search
                  size={15}
                  strokeWidth={1.6}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  value={patientQuery}
                  onChange={(event) => setPatientQuery(event.target.value)}
                  className={`${inputClass} pl-9`}
                  placeholder={t('register.searchOldPlaceholder')}
                  aria-label={t('register.searchOldAria')}
                />
              </div>
            </label>
            {patientQuery.trim().length >= 2 && (
              <ul className="anim-fade-up mt-2 space-y-1">
                {patientResults.length === 0 ? (
                  <li className="text-[11px] text-muted">
                    {t('register.noPatientMatch')}
                  </li>
                ) : (
                  patientResults.map((patient) => (
                    <li key={patient.rm} className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => selectPatient(patient)}
                        className="flex w-full min-w-0 flex-1 items-center justify-between gap-2 rounded-sm border border-border bg-surface px-2.5 py-2 text-left hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] text-ink">{patient.name}</span>
                          <span className="block font-mono text-[11px] tabular-nums text-muted">
                            {patient.memberNo ?? patient.rm} · {patient.phone}
                            {patient.birthDate ? ` · ${formatDmy(patient.birthDate)}` : ''}
                          </span>
                          <span className="block truncate text-[11px] text-muted">
                            {patient.address || t('register.addressEmpty')}
                          </span>
                        </span>
                        <span className="shrink-0 text-[11px] text-brand">{t('register.use')}</span>
                      </button>
                      <WhatsAppActions
                        compact
                        className="mt-1 shrink-0"
                        phone={patient.phone}
                        name={patient.name}
                        defaultTemplate="reminder"
                      />
                    </li>
                  ))
                )}
              </ul>
            )}
            {selectedPatient && (
              <p className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ok-ink">
                <span>
                  {t('register.selected')} · {selectedPatient.name} · {selectedPatient.memberNo ?? selectedPatient.rm}
                </span>
                <button
                  type="button"
                  onClick={resetPatientDraft}
                  className="shrink-0 text-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  {t('register.change')}
                </button>
              </p>
            )}
          </div>
              )}

              {(patientMode === 'new' || patientMode === 'member') && savedPatient && (
                <div className="rounded-md border border-border bg-surface-alt p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-ok-ink">
                    <CheckCircle2 size={13} strokeWidth={1.8} aria-hidden="true" />
                    {savedPatient.memberNo ? t('register.memberSaved') : t('register.patientSaved')}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="truncate text-[13px] font-medium text-ink">{savedPatient.name}</span>
                    {savedPatient.memberNo ? (
                      <span className="rounded-sm bg-sand px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-sand-ink">
                        {savedPatient.memberNo}
                      </span>
                    ) : (
                      <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                        {savedPatient.rm}
                      </span>
                    )}
                    {savedPatient.memberNo && savedPatient.rm !== savedPatient.memberNo && (
                      <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                        {savedPatient.rm}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {(patientMode === 'new' || patientMode === 'member' || selectedPatient) && (
                <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2" data-field="name">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  {t('register.fullName')} <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('name')} />
              </span>
              <input
                value={form.name}
                onChange={(event) => setField('name', event.target.value)}
                onBlur={() => touchWalkField('name')}
                readOnly={identityLocked}
                aria-invalid={Boolean(walkFieldErrors.name)}
                className={`${inputClass} ${walkFieldErrors.name ? ERROR_INPUT_CLASS : ''} ${identityLocked ? 'cursor-not-allowed bg-surface-alt text-muted' : ''}`}
                placeholder={t('register.namePh')}
                required
              />
              <FieldError message={walkFieldErrors.name} />
            </label>

            {patientMode !== 'member' && (
              <div className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('register.rmAuto')}</span>
                <div className="flex h-10 items-center justify-between gap-2 rounded-sm border border-border bg-surface-alt px-3">
                  <span className="font-mono text-[13px] tabular-nums text-ink">
                    {activePatient?.rm || (patientMode === 'new' ? nextPatientRm() : '—')}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted">{t('register.systemCreated')}</span>
                </div>
              </div>
            )}

            {(patientMode === 'member' || activePatient?.memberNo) && (
              <div className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  {t('register.memberNoAuto')}
                </span>
                <div className="flex h-10 items-center gap-2 rounded-sm border border-border bg-surface-alt px-3">
                  <span className="truncate font-mono text-[13px] tabular-nums text-ink">
                    {activePatient?.memberNo || previewMemberNo || '—'}
                  </span>
                </div>
              </div>
            )}

            <label className="block" data-field="birthPlace">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  {t('register.birthPlace')} <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('birthPlace')} />
              </span>
              <input
                value={form.birthPlace}
                onChange={(event) => setField('birthPlace', event.target.value)}
                onBlur={() => touchWalkField('birthPlace')}
                readOnly={identityLocked}
                aria-invalid={Boolean(walkFieldErrors.birthPlace)}
                className={`${inputClass} ${walkFieldErrors.birthPlace ? ERROR_INPUT_CLASS : ''} ${identityLocked ? 'cursor-not-allowed bg-surface-alt text-muted' : ''}`}
                placeholder={t('register.birthPlacePh')}
              />
              <FieldError message={walkFieldErrors.birthPlace} />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
              <div className="block" data-field="birthDate">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                  <span>
                    {t('register.birthDate')} <RequiredMark />
                  </span>
                  <FieldBadge show={walkInvalidFields.includes('birthDate')} />
                </span>
                <div className={walkFieldErrors.birthDate ? 'rounded-sm ring-2 ring-danger-bg' : ''}>
                  <DateField
                    value={form.birthDate || null}
                    onChange={(iso) => {
                      setField('birthDate', iso ?? '');
                      touchWalkField('birthDate', { birthDate: iso ?? '' });
                    }}
                    max={todayDate}
                    placeholder={t('register.birthDatePh')}
                    ariaLabel={t('register.birthDate')}
                    disabled={identityLocked}
                  />
                </div>
                <FieldError message={walkFieldErrors.birthDate} />
              </div>

              <div>
                <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('register.age')}</span>
                <div className="flex h-10 w-full items-center overflow-hidden rounded-sm border border-border bg-surface-alt px-3 font-mono text-[13px] tabular-nums text-muted">
                  <span className="truncate whitespace-nowrap">{ageDetail(form.birthDate, lang)}</span>
                </div>
              </div>
            </div>

            <SexField
              field="sex"
              value={form.sex}
              onChange={(value) => setField('sex', value)}
              error={walkSexError}
              disabled={identityLocked}
            />

            <label className="block sm:col-span-2" data-field="nik">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  NIK <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('nik')} />
              </span>
              <input
                value={form.nik}
                onChange={(event) => setField('nik', digitsOnly(event.target.value, 16))}
                onBlur={() => touchWalkField('nik')}
                readOnly={identityLocked}
                inputMode="numeric"
                maxLength={16}
                aria-invalid={Boolean(walkFieldErrors.nik)}
                className={`${inputClass} font-mono tabular-nums ${walkFieldErrors.nik ? ERROR_INPUT_CLASS : ''} ${identityLocked ? 'cursor-not-allowed bg-surface-alt text-muted' : ''}`}
                placeholder={t('register.nikPh')}
              />
              <FieldError message={walkFieldErrors.nik} />
            </label>

            <div className="block sm:col-span-2" data-field="phone">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-ink">
                  {t('register.phoneLabel')} <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('phone')} />
              </div>
              <PhoneInput
                name="reg-phone"
                ariaLabel={t('register.phoneLabel')}
                value={form.phone || null}
                onChange={(value) => setField('phone', value ?? '')}
                disabled={identityLocked}
                error={
                  walkFieldErrors.phone ||
                  (walkInvalidFields.includes('phone') ? t('register.phoneInvalid') : undefined)
                }
              />
            </div>

            <label className="block sm:col-span-2" data-field="address">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  {t('register.address')} <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('address')} />
              </span>
              <textarea
                rows={2}
                value={form.address}
                onChange={(event) => setField('address', event.target.value)}
                onBlur={() => touchWalkField('address')}
                readOnly={identityLocked}
                aria-invalid={Boolean(walkFieldErrors.address)}
                className={`w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${walkFieldErrors.address ? ERROR_INPUT_CLASS : ''} ${identityLocked ? 'cursor-not-allowed bg-surface-alt text-muted' : ''}`}
                placeholder={t('register.addressPh')}
              />
              <FieldError message={walkFieldErrors.address} />
            </label>

            <label className="block" data-field="occupation">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  {t('register.occupation')} <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('occupation')} />
              </span>
              <input
                value={form.occupation}
                onChange={(event) => setField('occupation', event.target.value)}
                onBlur={() => touchWalkField('occupation')}
                readOnly={identityLocked}
                aria-invalid={Boolean(walkFieldErrors.occupation)}
                className={`${inputClass} ${walkFieldErrors.occupation ? ERROR_INPUT_CLASS : ''} ${identityLocked ? 'cursor-not-allowed bg-surface-alt text-muted' : ''}`}
                placeholder={t('register.occupationPh')}
              />
              <FieldError message={walkFieldErrors.occupation} />
            </label>

            <div data-field="maritalStatus">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  {t('register.maritalStatus')} <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('maritalStatus')} />
              </span>
              <div className={walkFieldErrors.maritalStatus ? 'rounded-sm ring-2 ring-danger-bg' : ''}>
                <Select
                  value={form.maritalStatus || null}
                  options={maritalOptions}
                  onChange={(value) => setField('maritalStatus', value)}
                  placeholder={t('register.maritalPh')}
                  ariaLabel={t('register.maritalAria')}
                  disabled={identityLocked}
                />
              </div>
              <FieldError message={walkFieldErrors.maritalStatus} />
            </div>
          </div>

          <div data-field="category">
            <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
              <span>
                {t('register.visitPurpose')} <RequiredMark />
              </span>
              <FieldBadge show={walkInvalidFields.includes('category')} />
            </span>
            <div className={walkFieldErrors.category ? 'rounded-sm ring-2 ring-danger-bg' : ''}>
              <Segmented
                ariaLabel={t('register.visitPurposeAria')}
                value={walkCategory}
                disabled={me.role === 'dokter'}
                onChange={(value) => {
                  setWalkCategory(value as VisitCategory);
                  setWalkError('');
                  setWalkInvalidFields((current) => current.filter((field) => field !== 'category'));
                  setWalkFieldErrors((current) => {
                    if (!('category' in current)) return current;
                    const next = { ...current };
                    delete next.category;
                    return next;
                  });
                }}
                options={visitOptions}
                className="w-full"
              />
            </div>
            {!walkCategory && (
              <span className="mt-1 block text-[10px] text-muted">{t('register.visitHint')}</span>
            )}
            <FieldError message={walkFieldErrors.category} />
          </div>

          <label className="block" data-field="concern">
            <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
              <span>
                {t('register.concern')} <RequiredMark />
              </span>
              <FieldBadge show={walkInvalidFields.includes('concern')} />
            </span>
            <textarea
              rows={3}
              value={walkConcern}
              onChange={(event) => {
                setWalkConcern(event.target.value);
                setWalkError('');
                setWalkInvalidFields((current) => current.filter((field) => field !== 'concern'));
                setWalkFieldErrors((current) => {
                  if (!('concern' in current)) return current;
                  const next = { ...current };
                  delete next.concern;
                  return next;
                });
              }}
              onBlur={() => touchWalkField('concern')}
              aria-invalid={Boolean(walkFieldErrors.concern)}
              className={`w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${walkFieldErrors.concern ? ERROR_INPUT_CLASS : ''}`}
              placeholder={t('register.concernPh')}
            />
            <FieldError message={walkFieldErrors.concern} />
          </label>
                </>
              )}

            </>
          )}

          {walkError && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-danger-ink">
              <p>{walkError}</p>
              {duplicateTarget && (
                <button
                  type="button"
                  onClick={openDuplicatePatient}
                  className="h-7 rounded-sm border border-brand bg-surface px-2 text-[11px] font-medium text-brand hover:bg-sand"
                >
                  {t('register.openDuplicate', { rm: duplicateTarget.rm })}
                </button>
              )}
            </div>
          )}
        </div>
      </Drawer>

      <Drawer
        open={completeTarget !== null}
        onClose={() => {
          setCompleteTarget(null);
          setCompleteCheckIn(false);
          setCompleteError('');
          setCompleteSexError('');
          setCompleteFieldErrors({});
        }}
        eyebrow={completeCheckIn ? t('register.eyebrowVerify') : t('register.eyebrowPatient')}
        title={t('register.titleComplete')}
        widthClass="sm:w-[560px]"
        headerAction={
          <button
            type="button"
            onClick={() => {
              setCompleteTarget(null);
              setCompleteCheckIn(false);
              setCompleteError('');
              setCompleteSexError('');
              setCompleteFieldErrors({});
              // Beri jeda agar drawer verifikasi selesai bergeser keluar
              // sebelum pemindai dibuka (hindari dua overlay bertumpuk).
              window.setTimeout(() => setScanOpen(true), 220);
            }}
            aria-label={t('register.scanOther')}
            title={t('register.scanOther')}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <ScanLine size={13} strokeWidth={1.9} aria-hidden="true" />
            <span className="hidden sm:inline">{t('register.scanOther')}</span>
          </button>
        }
        footer={
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setCompleteTarget(null);
                setCompleteCheckIn(false);
                setCompleteError('');
                setCompleteSexError('');
                setCompleteFieldErrors({});
              }}
              className="h-11 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
            >
              {t('register.cancelAction')}
            </button>
            <button
              type="button"
              onClick={saveCompleteProfile}
              disabled={!completeFormValid}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50 sm:h-10"
            >
              <ShieldCheck size={15} strokeWidth={1.8} aria-hidden="true" />
              {completeCheckIn ? t('register.completeAndCheckInAction') : t('register.completeAndSave')}
            </button>
          </div>
        }
      >
        {completeTarget && (
          <div className="space-y-4">
            <div
              role="status"
              className="flex items-start gap-2 rounded-sm border border-ok-ink/25 bg-ok-bg px-3 py-2 text-[12px] leading-relaxed text-ok-ink"
            >
              <CheckCircle2 size={14} strokeWidth={1.9} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p>{t('register.foundBanner')}</p>
            </div>

            <div className="rounded-sm border border-border bg-surface-alt p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('booking.patientData')}
              </p>
              <dl className="mt-2 grid gap-2 text-[12px] sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                    {t('register.labelName')}
                  </dt>
                  <dd className="break-words text-ink">{completeTarget.name}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                    {t('register.labelRm')}
                  </dt>
                  <dd className="break-words font-mono tabular-nums text-ink">
                    {completeTarget.rm ?? '—'}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                    {t('register.labelPhone')}
                  </dt>
                  <dd className="break-words font-mono tabular-nums text-ink">
                    {completeTarget.phone}
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                    {t('register.scheduleLabel')}
                  </dt>
                  <dd className="flex flex-wrap items-center gap-x-1.5 gap-y-1 break-words text-ink">
                    <span className="font-mono tabular-nums">{completeTarget.code}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold uppercase tracking-[0.04em]">
                      {t(STATUS_KEY[completeTarget.status])}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDmy(dateOfBooking(completeTarget))} {formatTime(completeTarget.time)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{t(visitKey(completeTarget.category))}</span>
                  </dd>
                </div>
              </dl>
              {auditLines(completeTarget).length > 0 && (
                <ul className="mt-2 space-y-0.5 border-t border-border pt-2 text-[11px] leading-relaxed text-muted">
                  {auditLines(completeTarget).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              <p className="mt-2 border-t border-border pt-2 text-[11px] leading-relaxed text-muted">
                {t('register.completeMatchHint')}
              </p>
              <p className="mt-1.5 rounded-sm bg-surface px-2 py-1 text-[10px] leading-relaxed text-muted">
                {t('register.requiredFieldsNote')}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted sm:col-span-2">
                {t('register.identitySection')}
              </p>
              <label className="block sm:col-span-2" data-field="name">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                  <span>
                    {t('register.fullName')} <RequiredMark />
                  </span>
                  <FieldBadge show={Boolean(completeFieldErrors.name)} />
                </span>
                <input
                  value={completeForm.name}
                  onChange={(event) => setCompleteField('name', event.target.value)}
                  onBlur={() => touchCompleteField('name')}
                  aria-invalid={Boolean(completeFieldErrors.name)}
                  className={`${inputClass} ${completeFieldErrors.name ? ERROR_INPUT_CLASS : ''}`}
                  placeholder={t('register.namePh')}
                  autoFocus
                />
                <FieldError message={completeFieldErrors.name} />
              </label>

              <label className="block" data-field="nik">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                  <span>
                    NIK <RequiredMark />
                  </span>
                  <FieldBadge show={Boolean(completeFieldErrors.nik)} />
                </span>
                <input
                  value={completeForm.nik}
                  onChange={(event) => setCompleteField('nik', digitsOnly(event.target.value, 16))}
                  onBlur={() => touchCompleteField('nik')}
                  inputMode="numeric"
                  maxLength={16}
                  aria-invalid={Boolean(completeFieldErrors.nik)}
                  className={`${inputClass} font-mono tabular-nums ${completeFieldErrors.nik ? ERROR_INPUT_CLASS : ''}`}
                  placeholder={t('register.nikPh')}
                />
                <FieldError message={completeFieldErrors.nik} />
              </label>

              <label className="block" data-field="birthPlace">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                  <span>
                    {t('register.birthPlace')} <RequiredMark />
                  </span>
                  <FieldBadge show={Boolean(completeFieldErrors.birthPlace)} />
                </span>
                <input
                  value={completeForm.birthPlace}
                  onChange={(event) => setCompleteField('birthPlace', event.target.value)}
                  onBlur={() => touchCompleteField('birthPlace')}
                  aria-invalid={Boolean(completeFieldErrors.birthPlace)}
                  className={`${inputClass} ${completeFieldErrors.birthPlace ? ERROR_INPUT_CLASS : ''}`}
                  placeholder={t('register.birthPlacePh')}
                />
                <FieldError message={completeFieldErrors.birthPlace} />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
                <div className="block" data-field="birthDate">
                  <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                    <span>
                      {t('register.birthDate')} <RequiredMark />
                    </span>
                    <FieldBadge show={Boolean(completeFieldErrors.birthDate)} />
                  </span>
                  <div className={completeFieldErrors.birthDate ? 'rounded-sm ring-2 ring-danger-bg' : ''}>
                    <DateField
                      value={completeForm.birthDate || null}
                      onChange={(iso) => {
                      setCompleteField('birthDate', iso ?? '');
                      touchCompleteField('birthDate', { birthDate: iso ?? '' });
                    }}
                      max={todayDate}
                      placeholder={t('register.birthDatePh')}
                      ariaLabel={t('register.birthDate')}
                    />
                  </div>
                  <FieldError message={completeFieldErrors.birthDate} />
                </div>

                <div>
                  <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('register.age')}</span>
                  <div className="flex h-10 w-full items-center overflow-hidden rounded-sm border border-border bg-surface-alt px-3 font-mono text-[13px] tabular-nums text-muted">
                    <span className="truncate whitespace-nowrap">{ageDetail(completeForm.birthDate, lang)}</span>
                  </div>
                </div>
              </div>

              <SexField
                field="sex"
                value={completeForm.sex}
                onChange={(value) => setCompleteField('sex', value)}
                error={completeFieldErrors.sex || completeSexError}
              />

              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted sm:col-span-2">
                {t('register.contactSection')}
              </p>
              <div className="sm:col-span-2" data-field="phone">
                <PhoneInput
                  name="complete-phone"
                  label={t('register.phoneLabel')}
                  required
                  value={completeForm.phone || null}
                  onChange={(value) => setCompleteField('phone', value ?? '')}
                  error={completeFieldErrors.phone}
                />
              </div>

              <label className="block sm:col-span-2" data-field="address">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                  <span>
                    {t('register.address')} <RequiredMark />
                  </span>
                  <FieldBadge show={Boolean(completeFieldErrors.address)} />
                </span>
                <textarea
                  rows={2}
                  value={completeForm.address}
                  onChange={(event) => setCompleteField('address', event.target.value)}
                  onBlur={() => touchCompleteField('address')}
                  aria-invalid={Boolean(completeFieldErrors.address)}
                  className={`w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${completeFieldErrors.address ? ERROR_INPUT_CLASS : ''}`}
                  placeholder={t('register.addressPh')}
                />
                <FieldError message={completeFieldErrors.address} />
              </label>

              <label className="block" data-field="occupation">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                  <span>
                    {t('register.occupation')} <RequiredMark />
                  </span>
                  <FieldBadge show={Boolean(completeFieldErrors.occupation)} />
                </span>
                <input
                  value={completeForm.occupation}
                  onChange={(event) => setCompleteField('occupation', event.target.value)}
                  onBlur={() => touchCompleteField('occupation')}
                  aria-invalid={Boolean(completeFieldErrors.occupation)}
                  className={`${inputClass} ${completeFieldErrors.occupation ? ERROR_INPUT_CLASS : ''}`}
                  placeholder={t('register.occupationPh')}
                />
                <FieldError message={completeFieldErrors.occupation} />
              </label>

              <div data-field="maritalStatus">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                  <span>
                    {t('register.maritalStatus')} <RequiredMark />
                  </span>
                  <FieldBadge show={Boolean(completeFieldErrors.maritalStatus)} />
                </span>
                <div className={completeFieldErrors.maritalStatus ? 'rounded-sm ring-2 ring-danger-bg' : ''}>
                  <Select
                    value={completeForm.maritalStatus || null}
                    options={maritalOptions}
                    onChange={(value) => setCompleteField('maritalStatus', value)}
                    placeholder={t('register.maritalPh')}
                    ariaLabel={t('register.maritalAria')}
                  />
                </div>
                <FieldError message={completeFieldErrors.maritalStatus} />
              </div>
            </div>

            {completeError && (
              <p className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">{completeError}</p>
            )}
          </div>
        )}
      </Drawer>

      <Drawer
        open={rxTarget !== null}
        onClose={() => setRxTarget(null)}
        eyebrow={t('register.rxEyebrow')}
        title={t('register.rxTitle')}
        widthClass="sm:w-[560px]"
        footer={
          rxTarget ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setRxTarget(null)}
                className="h-10 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
              >
                {t('register.close')}
              </button>
              <button
                type="button"
                disabled={rxTarget.prescriptionVerified}
                onClick={() => {
                  verifyPrescription(rxTarget.code);
                  pushToast(t('register.rxVerifiedToast', { code: rxTarget.code }));
                  setRxTarget(null);
                }}
                className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {rxTarget.prescriptionVerified ? t('register.rxSent') : t('register.rxSend')}
              </button>
            </div>
          ) : null
        }
      >
        {rxTarget && (
          <div className="space-y-4">
            <div className="rounded-sm border border-border bg-surface-alt p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {rxTarget.prescriptionVerified ? t('register.rxVerified') : t('register.rxAwaiting')}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink">
                <span className="font-mono tabular-nums">{rxTarget.code}</span>
                <span aria-hidden="true">·</span>
                <span>{rxTarget.name}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{rxTarget.phone}</span>
                <span aria-hidden="true">·</span>
                <span>{formatTime(rxTarget.time)} WIB</span>
              </p>
            </div>

            {rxTarget.prescription?.photo ? (
              <PrescriptionPhotoViewer
                src={rxTarget.prescription.photo}
                name={rxTarget.prescription.photoName}
                alt={t('register.rxPhotoAlt', { code: rxTarget.code })}
              />
            ) : (
              <p className="rounded-sm border border-border bg-surface p-3 text-[12px] text-muted">
                {t('register.rxPhotoMissing')}
              </p>
            )}

            <p className="text-[11px] leading-relaxed text-muted">
              {t('register.rxMatchHint')}
            </p>
          </div>
        )}
      </Drawer>

      <QrScanDrawer
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetected={(raw) => {
          // Tutup pemindai lebih dulu, lalu verifikasi setelah animasi keluar
          // selesai agar drawer verifikasi tidak bertumpuk dengan pemindai.
          setScanOpen(false);
          window.setTimeout(() => runVerify(raw, true), 220);
        }}
      />

      <Drawer
        open={obatOpen}
        onClose={() => setObatOpen(false)}
        eyebrow={t('register.eyebrow')}
        title={t('register.rxWalkIn')}
        widthClass="sm:w-[420px]"
        footer={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setObatOpen(false)}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
            >
              {t('register.close')}
            </button>
            <button
              type="button"
              onClick={submitObatMandiri}
              disabled={
                clinicClosedToday ||
                obatName.trim().length < 3 ||
                !phoneLooksValid(obatPhone) ||
                !autoSlot
              }
              className="inline-flex h-10 flex-1 items-center justify-center rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('register.obatSubmit')}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[12px] leading-relaxed text-muted">
            {t('register.obatHint')}
          </p>

          {obatTicket ? (
            <div className="rounded-sm border border-border bg-surface-alt p-4 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t('register.queueNumber')}
              </p>
              <p className="mt-1 font-mono text-[24px] font-semibold tabular-nums text-ink">
                {obatTicket.code}
              </p>
              <p className="mt-1 text-[11px] text-muted">
                {t('register.obatCheckedIn', {
                  name: obatTicket.name,
                  time: formatTime(obatTicket.time),
                })}
              </p>
              <button
                type="button"
                onClick={() => setObatTicket(null)}
                className="mt-3 inline-flex h-8 items-center rounded-sm border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-sand"
              >
                {t('register.obatCreateAnother')}
              </button>
            </div>
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('register.obatNameLabel')}
                </span>
                <input
                  value={obatName}
                  onChange={(event) => {
                    setObatName(event.target.value);
                    setObatError('');
                  }}
                  placeholder={t('register.patientNamePh')}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <PhoneInput
                name="obat-phone"
                label={t('register.phoneLabel')}
                compact
                value={obatPhone || null}
                onChange={(value) => {
                  setObatPhone(value ?? '');
                  setObatError('');
                }}
              />
              {obatError && <p className="text-[11px] text-danger-ink">{obatError}</p>}
            </>
          )}
        </div>
      </Drawer>

      <Drawer
        open={therapistOpen}
        onClose={() => setTherapistOpen(false)}
        eyebrow={t('register.therapistBooking')}
        title={t('register.therapistBooking')}
        widthClass="sm:w-[520px]"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => setTherapistOpen(false)}
              className="h-11 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
            >
              {t('register.cancelAction')}
            </button>
            <button
              type="button"
              onClick={createTherapistBooking}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
            >
              <CalendarClock size={15} strokeWidth={1.8} aria-hidden="true" />
              {t('register.therapistBooking')}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-md border border-border bg-surface-alt p-3">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('register.therapistMemberMode')}
            </span>
            <Segmented
              ariaLabel={t('register.therapistMemberMode')}
              value={therapistMode}
              onChange={(value) => {
                setTherapistMode(value === 'existing' ? 'existing' : 'new');
                setTherapistError('');
              }}
              options={[
                { value: 'new', label: t('register.therapistNew') },
                { value: 'existing', label: t('register.therapistExisting') },
              ]}
              className="w-full"
            />
            <p className="mt-1.5 text-[11px] text-muted">{t('register.therapistMemberHint')}</p>
          </div>

          {therapistMode === 'new' ? (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('register.therapistName')}
                </span>
                <input
                  value={therapistName}
                  onChange={(event) => {
                    setTherapistName(event.target.value);
                    setTherapistError('');
                  }}
                  placeholder={t('register.namePh')}
                  autoComplete="off"
                  className={inputClass}
                />
              </label>
              <div>
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('register.therapistPhone')}
                </span>
                <PhoneInput
                  name="therapist-phone"
                  ariaLabel={t('register.therapistPhone')}
                  value={therapistPhone || null}
                  onChange={(value) => {
                    setTherapistPhone(value ?? '');
                    setTherapistError('');
                  }}
                />
              </div>
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('register.therapistNik')}
                </span>
                <input
                  value={therapistNik}
                  onChange={(event) => {
                    setTherapistNik(event.target.value.replace(/\D/g, '').slice(0, 16));
                    setTherapistError('');
                  }}
                  inputMode="numeric"
                  placeholder={t('register.nikPh')}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </label>
            </div>
          ) : (
            <div>
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('register.therapistPatient')}
              </span>
              <input
                value={therapistQuery}
                onChange={(event) => setTherapistQuery(event.target.value)}
                placeholder={t('register.searchOldPlaceholder')}
                className={inputClass}
              />
              {therapistResults.length > 0 && (
                <ul className="mt-1 overflow-hidden rounded-sm border border-border bg-surface">
                  {therapistResults.map((patient) => (
                    <li key={patient.rm}>
                      <button
                        type="button"
                        onClick={() => {
                          setTherapistPatient(patient);
                          setTherapistQuery(`${patient.name} · ${patient.memberNo ?? patient.rm}`);
                          setTherapistError('');
                        }}
                        className="flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2 text-left text-[12px] text-ink last:border-b-0 hover:bg-surface-alt"
                      >
                        <span>{patient.name}</span>
                        <span className="font-mono text-[11px] tabular-nums text-muted">
                          {patient.memberNo ?? '—'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {therapistPatient && (
                <p className="mt-1.5 rounded-sm bg-surface-alt px-2.5 py-1.5 text-[11px] text-muted">
                  {therapistPatient.name} ·{' '}
                  <span className="font-mono tabular-nums">
                    {therapistPatient.memberNo ?? t('register.memberNoAuto')}
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('register.therapistAssign')}
            </span>
            <Segmented
              ariaLabel={t('register.assignMode')}
              value={therapistAssignMode}
              onChange={(value) => {
                setTherapistAssignMode(value === 'manual' ? 'manual' : 'auto');
                setTherapistError('');
              }}
              options={[
                { value: 'auto', label: t('register.assignAuto') },
                { value: 'manual', label: t('register.assignManual') },
              ]}
              className="w-full"
            />
            {therapistAssignMode === 'auto' ? (
              <div className="mt-2">
                {autoTherapist ? (
                  <div className="flex items-center gap-2 rounded-md border border-border bg-surface-alt p-2.5">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold text-brand">
                      {initialsOf(autoTherapist.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-ink">
                        {autoTherapist.name}
                      </p>
                      <p className="text-[11px] text-muted">
                        {t('register.therapistQueueCount', {
                          count: therapistQueueOf(autoTherapist.id).length,
                        })}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-danger-ink">
                    {t('register.therapistNoStaff')}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-muted">{t('register.assignAutoHint')}</p>
              </div>
            ) : (
              <div className="mt-2 space-y-1.5">
                {allTherapists.length === 0 && (
                  <p className="text-[11px] text-danger-ink">{t('register.therapistNoStaff')}</p>
                )}
                {allTherapists.map((member) => {
                  const queue = therapistQueueOf(member.id);
                  const offline = member.active === false;
                  const busy = queue.some((booking) => booking.status === 'In Room');
                  const statusKey = offline
                    ? 'register.therapistOffline'
                    : busy
                      ? 'register.therapistBusy'
                      : 'register.therapistAvailable';
                  const statusTone = offline
                    ? 'bg-sand text-muted'
                    : busy
                      ? 'bg-warn-bg text-warn-ink'
                      : 'bg-ok-bg text-ok-ink';
                  const selected = therapistAssignId === member.id;
                  const expanded = expandedTherapistId === member.id;
                  return (
                    <div
                      key={member.id}
                      className={`rounded-md border bg-surface transition-colors ${
                        selected ? 'border-brand' : 'border-border'
                      } ${offline ? 'opacity-60' : ''}`}
                    >
                      <div className="flex items-center gap-2 p-2">
                        <button
                          type="button"
                          disabled={offline}
                          onClick={() => {
                            setTherapistAssignId(member.id);
                            setTherapistError('');
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-not-allowed"
                        >
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold text-brand">
                            {initialsOf(member.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-ink">
                              {member.name}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium ${statusTone}`}>
                                {t(statusKey)}
                              </span>
                              <span className="text-[11px] text-muted">
                                {t('register.therapistQueueCount', { count: queue.length })}
                              </span>
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedTherapistId(expanded ? '' : member.id)}
                          aria-expanded={expanded}
                          aria-label={t('register.therapistExpand')}
                          className="tap inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-ink hover:bg-surface-alt"
                        >
                          {expanded ? (
                            <ChevronUp size={15} strokeWidth={1.7} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={15} strokeWidth={1.7} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {expanded && (
                        <ul className="border-t border-border px-2.5 py-1.5">
                          {queue.length === 0 ? (
                            <li className="py-1 text-[11px] text-muted">
                              {t('register.therapistNoPatients')}
                            </li>
                          ) : (
                            queue.map((booking) => (
                              <li
                                key={booking.code}
                                className="flex items-start justify-between gap-2 border-b border-border py-1.5 text-[11px] last:border-b-0"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate font-medium text-ink">
                                    {booking.name}
                                  </span>
                                  <span className="block truncate text-[10px] text-muted">
                                    {booking.memberNo ?? booking.rm ?? '—'} ·{' '}
                                    {booking.serviceName ?? '—'} · {booking.time}
                                  </span>
                                </span>
                                <span className="shrink-0 text-[10px] text-muted">
                                  {t(stageOf(booking).labelKey)}
                                </span>
                              </li>
                            ))
                          )}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('register.therapistService')}
            </span>
            <Select
              value={therapistServiceId}
              onChange={(value) => {
                setTherapistServiceId(value);
                setTherapistError('');
              }}
              options={[
                { value: '', label: '—' },
                ...therapistServices.map((service) => ({
                  value: service.id,
                  label: service.name,
                })),
              ]}
            />
          </label>

          <div>
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('register.therapistDate')}
            </span>
            <DateField
              value={therapistDate || null}
              onChange={(iso) => {
                setTherapistDate(iso ?? todayDate);
                setTherapistTime('');
                setTherapistError('');
              }}
            />
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('register.therapistSlot')}
            </span>
            {therapistSlotTimes.length === 0 ? (
              <p className="rounded-sm border border-dashed border-border px-3 py-3 text-[11px] text-muted">
                {isClosedOn(settings, therapistDate)
                  ? t('register.closedError')
                  : t('register.therapistNoSlots')}
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {therapistSlotTimes.map((time) => {
                  const active = therapistTime === time;
                  return (
                    <button
                      key={time}
                      type="button"
                      onClick={() => {
                        setTherapistTime(time);
                        setTherapistError('');
                      }}
                      aria-pressed={active}
                      className={`h-9 rounded-sm border font-mono text-[11px] tabular-nums transition-colors ${
                        active
                          ? 'border-brand bg-sand text-sand-ink'
                          : 'border-border bg-surface text-ink hover:bg-surface-alt'
                      }`}
                    >
                      {time}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('register.therapistConcern')}
            </span>
            <textarea
              value={therapistConcern}
              onChange={(event) => setTherapistConcern(event.target.value)}
              rows={3}
              placeholder={t('register.concernPh')}
              className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>

          {therapistError && (
            <p role="alert" className="text-[11px] text-danger-ink">
              {therapistError}
            </p>
          )}
        </div>
      </Drawer>

      <ToastHost />
    </div>
  );
}
