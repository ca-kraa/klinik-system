import { useState, type ReactNode } from 'react';
import { useStore } from '@nanostores/react';
import {
  CalendarDays,
  CheckCircle2,
  DoorOpen,
  Eye,
  EyeOff,
  FileImage,
  FlaskConical,
  ListOrdered,
  Mars,
  Megaphone,
  ScanLine,
  Search,
  ShieldCheck,
  Stethoscope,
  UserPlus,
  Users,
  Venus,
} from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Drawer from '../../ui/react/Drawer';
import Segmented from '../../ui/react/Segmented';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { BookingStatusPill } from '../../ui/react/StatusPill';
import QrScanDrawer, { parseQrPayload } from './QrScanDrawer';
import RefreshButton from '../../ui/react/RefreshButton';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import {
  $activeCall,
  $bookings,
  $slots,
  addPatient,
  availableSlotsOn,
  cancelBooking,
  clearActiveCall,
  completeBookingProfile,
  createBooking,
  findPatientByNik,
  findPatientByPhone,
  findPatientByRm,
  linkMemberRm,
  nextMemberNumber,
  nextPatientRm,
  requestCall,
  searchPatients,
  updateBookingStatus,
  updatePatient,
  verifyPrescription,
  type NewPatientInput,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { dateOfBooking, type Booking, type Patient, type VisitCategory } from '../../../stores/seed';
import {
  ageDetail,
  digitsOnly,
  formatRmInput,
  formatTime,
  maskBirthDate,
  maskName,
  maskNik,
  maskPhone,
} from '../../../lib/format';
import { queueOf } from '../../../lib/queue';
import { formatDateLong, todayIso } from '../../../lib/date';

const scanStatusLabel = (status: Booking['status']): string =>
  status === 'Booked'
    ? 'belum check-in'
    : status === 'Checked-In'
      ? 'sudah check-in'
      : status === 'In Room'
        ? 'sedang di ruang konsultasi'
        : 'sudah selesai';

const VISIT_OPTIONS = [
  { value: 'Kulit', label: 'Kulit' },
  { value: 'Kelamin', label: 'Kelamin' },
  { value: 'Estetika', label: 'Estetika' },
  { value: 'Resep', label: 'Tebus Resep' },
];

const SEX_OPTIONS = [
  { value: 'L', label: 'Laki-laki' },
  { value: 'P', label: 'Perempuan' },
];

const MARITAL_OPTIONS = [
  { value: 'Belum menikah', label: 'Belum menikah' },
  { value: 'Menikah', label: 'Menikah' },
  { value: 'Cerai', label: 'Cerai' },
];

const PATIENT_MODE_OPTIONS = [
  { value: 'existing', label: 'Pasien Lama' },
  { value: 'new', label: 'Pasien Baru' },
  { value: 'member', label: 'Member Baru' },
];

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

interface VerifyResult {
  tone: 'ok' | 'error';
  message: string;
  booking?: Booking;
  bookings?: Booking[];
  patient?: Patient;
}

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
function FieldBadge({ show, label = 'Wajib diisi' }: { show: boolean; label?: string }) {
  if (!show) return null;
  return (
    <span className="shrink-0 rounded-sm bg-danger-bg px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-danger-ink">
      {label}
    </span>
  );
}

function SexField({
  value,
  onChange,
  error,
  field,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  /** Atribut data-field agar drawer bisa menggulir ke bagian ini. */
  field?: string;
}) {
  return (
    <div className="sm:col-span-2" data-field={field}>
      <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
        <span>
          Jenis Kelamin <RequiredMark />
        </span>
        {value === 'L' || value === 'P' ? null : (
          <span className="rounded-sm bg-warn-bg px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-warn-ink">
            Wajib dipilih
          </span>
        )}
      </span>
      <div role="radiogroup" aria-label="Jenis kelamin" className="grid grid-cols-2 gap-2">
        {SEX_OPTIONS.map((option) => {
          const selected = value === option.value;
          const Icon = option.value === 'P' ? Venus : Mars;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.value)}
              className={`tap flex h-12 items-center justify-center gap-2 rounded-sm border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
                selected
                  ? 'border-brand bg-brand text-white'
                  : error
                    ? 'border-danger-ink bg-danger-bg text-danger-ink'
                    : 'border-border bg-surface text-ink hover:bg-sand'
              }`}
            >
              <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
              {option.label}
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
          Pilih salah satu sebelum menyimpan data pasien.
        </p>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  icon,
  delay,
}: {
  label: string;
  value: number;
  hint: string;
  icon: ReactNode;
  delay: string;
}) {
  return (
    <div className={`anim-fade-up ${delay} hover-lift rounded-md border border-border bg-surface p-4 shadow-hairline`}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-mono text-[26px] font-semibold leading-none tabular-nums text-ink">{value}</p>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-alt text-brand">
          {icon}
        </span>
      </div>
      <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
      <p className="mt-0.5 text-[11px] text-muted">{hint}</p>
    </div>
  );
}

export default function RegisterView() {
  const bookings = useStore($bookings);
  const slots = useStore($slots);
  const [queueQuery, setQueueQuery] = useState('');
  const today = queueOf(bookings, 'today');
  const queueTerm = queueQuery.trim().toLowerCase();
  const queue = queueTerm
    ? today.filter((booking) =>
        [
          booking.code,
          booking.name,
          booking.rm ?? '',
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
    : today;
  const queuePage = usePagination(queue.length);
  const visibleQueue = queue.slice(queuePage.start, queuePage.end);

  const [maskOverrides, setMaskOverrides] = useState<Record<string, boolean>>({});
  const [verify, setVerify] = useState('');
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [verifyMasked, setVerifyMasked] = useState(true);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState<string | null>(null);
  const [callTarget, setCallTarget] = useState<Booking | null>(null);
  const [callBusy, setCallBusy] = useState(false);
  const activeCall = useStore($activeCall);

  const [completeTarget, setCompleteTarget] = useState<Booking | null>(null);
  const [completeForm, setCompleteForm] = useState(EMPTY_PATIENT_FORM);
  const [completeError, setCompleteError] = useState('');
  const [completeSexError, setCompleteSexError] = useState('');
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
  const [linkRm, setLinkRm] = useState('');
  const [linkError, setLinkError] = useState('');
  const [walkCategory, setWalkCategory] = useState<VisitCategory | ''>('');
  const [walkConcern, setWalkConcern] = useState('');
  const [walkError, setWalkError] = useState('');
  const [walkSexError, setWalkSexError] = useState('');
  /** Field yang gagal validasi; dipakai untuk badge dan auto-scroll. */
  const [walkInvalidFields, setWalkInvalidFields] = useState<string[]>([]);
  const patientResults = patientQuery.trim().length >= 2 ? searchPatients(patientQuery).slice(0, 5) : [];
  const activePatient = selectedPatient ?? savedPatient;

  const waiting = today.filter((booking) => booking.status === 'Checked-In').length;
  const inRoom = today.filter((booking) => booking.status === 'In Room').length;
  const availableTimes = availableSlotsOn(slots, bookings, todayIso());
  const slotsLeft = availableTimes.length;
  const autoSlot = availableTimes[0];

  const applyBookingToResult = (code: string) => {
    const fresh = $bookings.get().find((row) => row.code === code);
    setVerifyResult((current) => {
      if (!current) return current;
      const isTarget = (row: Booking) => row.code === code;
      return {
        ...current,
        booking:
          current.booking && isTarget(current.booking) ? (fresh ?? current.booking) : current.booking,
        bookings: current.bookings?.map((row) => (isTarget(row) ? (fresh ?? row) : row)),
      };
    });
  };

  const runVerify = (raw: string, fromScan = false) => {
    const clean = parseQrPayload(raw).trim();
    const upper = clean.toUpperCase();
    if (!clean) return;
    setVerify(upper);

    const match = bookings.find((booking) => booking.code.toUpperCase() === upper);
    if (match) {
      const patient = match.rm ? findPatientByRm(match.rm) : undefined;
      const related = patient
        ? bookings.filter((booking) => booking.rm === patient.rm)
        : [match];
      setHighlight(match.code);
      setVerifyResult({ tone: 'ok', message: '', booking: match, patient, bookings: related });
      setVerifyMasked(true);
      if (fromScan) {
        pushToast(`Data ${match.code} ditemukan · ${match.name}.`, 'success');
        // Satu QR, dua metode: data belum lengkap → wajib lengkapi dulu lalu check-in;
        // booking online yang sudah lengkap → langsung check-in otomatis.
        window.setTimeout(() => {
          if (match.profileIncomplete && match.category !== 'Resep') {
            openCompleteProfile(match, { checkIn: true });
            return;
          }
          if (match.status === 'Booked') {
            checkInBooking(match);
            return;
          }
          pushToast(
            `${match.code} · ${match.name} sudah pernah dipindai (${scanStatusLabel(match.status)}).`,
            'warning',
          );
        }, 320);
      }
      return;
    }

    const patient = findPatientByRm(upper) ?? findPatientByPhone(clean);
    if (patient) {
      const related = bookings.filter((booking) => booking.rm === patient.rm);
      const todayBooking = related.find((booking) => dateOfBooking(booking) === todayIso());
      setHighlight(todayBooking?.code ?? null);
      setVerifyResult({
        tone: 'ok',
        message: '',
        patient,
        booking: todayBooking,
        bookings: related,
      });
      setVerifyMasked(true);
      if (fromScan) {
        pushToast(`Data ${patient.rm} ditemukan · ${patient.name}.`, 'success');
        if (todayBooking) {
          window.setTimeout(() => {
            if (todayBooking.profileIncomplete && todayBooking.category !== 'Resep') {
              openCompleteProfile(todayBooking, { checkIn: true });
              return;
            }
            if (todayBooking.status === 'Booked') {
              checkInBooking(todayBooking);
              return;
            }
            pushToast(
              `${todayBooking.code} · ${patient.name} sudah pernah dipindai (${scanStatusLabel(todayBooking.status)}).`,
              'warning',
            );
          }, 320);
        }
      }
      return;
    }

    setHighlight(null);
    setVerifyResult({
      tone: 'error',
      message: `Kode / No. RM "${upper}" tidak ditemukan pada antrean hari ini.`,
    });
  };

  const submitVerify = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    runVerify(verify);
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
    applyBookingToResult(booking.code);
  };

  const setCompleteField = (key: keyof typeof completeForm, value: string) => {
    setCompleteForm((current) => ({ ...current, [key]: value }));
    if (key === 'sex') setCompleteSexError('');
  };

  const saveCompleteProfile = () => {
    if (!completeTarget) return;
    setCompleteSexError('');
    if (completeForm.name.trim().length < 3) {
      setCompleteError('Nama pasien minimal 3 karakter.');
      return;
    }
    if (!/^\d{9,13}$/.test(completeForm.phone.trim())) {
      setCompleteError('Nomor HP harus 9–13 digit angka.');
      return;
    }
    const duplicatePhone = findPatientByPhone(completeForm.phone.trim());
    if (duplicatePhone && duplicatePhone.rm !== completeTarget.rm) {
      setCompleteError(
        `Nomor HP sudah terdaftar untuk ${duplicatePhone.name} (${duplicatePhone.rm}).`,
      );
      return;
    }
    const duplicateNik = findPatientByNik(completeForm.nik.trim());
    if (duplicateNik && duplicateNik.rm !== completeTarget.rm) {
      setCompleteError(`NIK sudah terdaftar untuk ${duplicateNik.name} (${duplicateNik.rm}).`);
      return;
    }
    if (!/^\d{16}$/.test(completeForm.nik.trim())) {
      setCompleteError('NIK harus 16 digit angka.');
      return;
    }
    if (!completeForm.birthPlace.trim()) {
      setCompleteError('Tempat lahir wajib diisi untuk verifikasi.');
      return;
    }
    if (!completeForm.birthDate) {
      setCompleteError('Tanggal lahir wajib diisi untuk verifikasi.');
      return;
    }
    if (completeForm.sex !== 'L' && completeForm.sex !== 'P') {
      setCompleteError('');
      setCompleteSexError('Jenis kelamin wajib dipilih agar data pasien valid.');
      return;
    }
    if (!completeForm.address.trim()) {
      setCompleteError('Alamat wajib diisi untuk verifikasi.');
      return;
    }
    if (!completeForm.occupation.trim()) {
      setCompleteError('Pekerjaan wajib diisi untuk verifikasi.');
      return;
    }
    if (!completeForm.maritalStatus) {
      setCompleteError('Status perkawinan wajib dipilih untuk verifikasi.');
      return;
    }
    const details: NewPatientInput = {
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
    const patient = completeTarget.rm ? updatePatient(completeTarget.rm, details) : addPatient(details);
    if (!patient) {
      setCompleteError('Data pasien tidak ditemukan.');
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
    });
    if (completeCheckIn) {
      updateBookingStatus(completeTarget.code, 'Checked-In');
      pushToast(`Data ${completeTarget.code} terverifikasi · pasien check-in.`);
    } else {
      pushToast(`Data ${completeTarget.code} dilengkapi.`);
    }
    setCompleteTarget(null);
    setCompleteCheckIn(false);
    setCompleteError('');
    setCompleteSexError('');
    // Hasil verifikasi tetap tampil (tidak dihapus setelah check-in) dan
    // memakai booking terbaru dari store agar statusnya ikut ter-update.
    applyBookingToResult(completeTarget.code);
  };

  const setField = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === 'sex') setWalkSexError('');
    if (walkInvalidFields.includes(key)) {
      setWalkInvalidFields((current) => current.filter((field) => field !== key));
    }
  };

  /** Gulir drawer ke field yang gagal validasi, lalu fokuskan kontrolnya. */
  const scrollWalkField = (field: string) => {
    requestAnimationFrame(() => {
      const scope = document.querySelector('[role="dialog"] .scroll-slim');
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
    scrollWalkField(firstField);
    return false;
  };

  const resetPatientDraft = () => {
    setSelectedPatient(null);
    setSavedPatient(null);
    setGenerated(null);
    setPatientQuery('');
    setForm(EMPTY_PATIENT_FORM);
    setPreviewMemberNo('');
    setLinkRm('');
    setLinkError('');
  };

  const switchMode = (mode: string) => {
    setPatientMode(mode === 'new' ? 'new' : mode === 'member' ? 'member' : 'existing');
    resetPatientDraft();
    if (mode === 'member') setPreviewMemberNo(nextMemberNumber());
    setWalkError('');
    setWalkSexError('');
    setWalkInvalidFields([]);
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
    setWalkCategory('');
    setWalkError('');
    setWalkSexError('');
    setWalkInvalidFields([]);
  };

  const readForm = (): NewPatientInput => ({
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
    const problems: Array<[string, string]> = [];
    setWalkSexError('');
    if (form.name.trim().length < 3) {
      problems.push(['name', 'Nama pasien minimal 3 karakter.']);
    }
    if (!form.birthPlace.trim()) {
      problems.push(['birthPlace', 'Tempat lahir wajib diisi.']);
    }
    if (!form.birthDate) {
      problems.push(['birthDate', 'Tanggal lahir wajib diisi.']);
    }
    if (form.sex !== 'L' && form.sex !== 'P') {
      problems.push(['sex', 'Jenis kelamin wajib dipilih agar data pasien valid.']);
    }
    if (!/^\d{16}$/.test(form.nik.trim())) {
      problems.push(['nik', 'NIK harus 16 digit angka.']);
    } else {
      const duplicateNik = findPatientByNik(form.nik.trim());
      if (duplicateNik && duplicateNik.rm !== activePatient?.rm) {
        problems.push([
          'nik',
          `NIK sudah terdaftar untuk ${duplicateNik.name} (${duplicateNik.rm}).`,
        ]);
      }
    }
    if (!/^\d{9,13}$/.test(form.phone.trim())) {
      problems.push(['phone', 'Nomor HP harus 9–13 digit angka.']);
    } else {
      const duplicatePhone = findPatientByPhone(form.phone.trim());
      if (duplicatePhone && duplicatePhone.rm !== activePatient?.rm) {
        problems.push([
          'phone',
          `Nomor HP sudah terdaftar untuk ${duplicatePhone.name} (${duplicatePhone.rm}).`,
        ]);
      }
    }
    if (!form.address.trim()) {
      problems.push(['address', 'Alamat wajib diisi.']);
    }
    if (!form.occupation.trim()) {
      problems.push(['occupation', 'Pekerjaan wajib diisi.']);
    }
    if (!form.maritalStatus) {
      problems.push(['maritalStatus', 'Status perkawinan wajib dipilih.']);
    }
    if (problems.length > 0) return failWalkFields(problems);
    setWalkInvalidFields([]);
    return true;
  };

  const validateVisit = (): boolean => {
    if (!validatePatient()) return false;
    const problems: Array<[string, string]> = [];
    if (!walkCategory) problems.push(['category', 'Tujuan kunjungan wajib dipilih.']);
    if (!walkConcern.trim()) problems.push(['concern', 'Keluhan wajib diisi.']);
    if (problems.length > 0) return failWalkFields(problems);
    setWalkInvalidFields([]);
    return true;
  };

  const openWalkIn = () => {
    setWalkOpen(true);
  };

  const scrollDrawerTop = () => {
    requestAnimationFrame(() => {
      document.querySelector('[role="dialog"] .scroll-slim')?.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const saveNewPatient = () => {
    if (!validatePatient()) return;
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

  const linkSavedMemberRm = () => {
    if (!savedPatient?.memberNo) return;
    const result = linkMemberRm(savedPatient.memberNo, linkRm);
    if (!result.ok || !result.patient) {
      setLinkError(result.error ?? 'No. RM gagal dihubungkan.');
      return;
    }
    setSavedPatient(result.patient);
    setLinkRm('');
    setLinkError('');
    pushToast(`No. RM ${result.patient.rm} terhubung ke member ${result.patient.memberNo}.`);
  };

  const generateQueue = () => {
    const base = activePatient;
    if (!base) {
      setWalkError('Pilih pasien lama atau simpan pasien baru dulu.');
      return;
    }
    if (!validateVisit()) return;
    if (!autoSlot) {
      setWalkError('Tidak ada slot tersisa untuk hari ini.');
      return;
    }
    const details = readForm();
    const patient = updatePatient(base.rm, details) ?? base;
    const booking = createBooking({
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
   * Tembus obat mandiri: hanya nomor antrean, tanpa No. RM dan tanpa rekam
   * medis. Pasien langsung check-in agar masuk antrean apotek.
   */
  const submitObatMandiri = () => {
    if (obatName.trim().length < 3) {
      setObatError('Nama pasien minimal 3 karakter.');
      return;
    }
    if (digitsOnly(obatPhone).length < 8) {
      setObatError('Nomor HP minimal 8 angka.');
      return;
    }
    if (!autoSlot) {
      setObatError('Tidak ada slot tersisa untuk hari ini.');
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
    pushToast(`${booking.code} dibuat. Pasien tembus obat otomatis check-in.`);
  };

  /**
   * Front desk tidak memanggil langsung: permintaan dikirim ke dokter untuk
   * divalidasi, baru setelah itu panggilan diumumkan di layar antrean.
   */
  const sendCallRequest = async () => {
    if (!callTarget) return;
    setCallBusy(true);
    const ok = await requestCall({
      code: callTarget.code,
      name: callTarget.name,
      point: 'dokter',
      status: 'pending',
      requestedBy: me?.name,
    });
    setCallBusy(false);
    if (!ok) {
      pushToast('Permintaan panggilan gagal dikirim. Periksa koneksi lalu coba lagi.', 'error');
      return;
    }
    pushToast(`${callTarget.code} menunggu validasi dokter.`, 'info');
    setCallTarget(null);
  };

  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  return (
    <div className="space-y-5">
      <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              Meja registrasi
            </p>
            <h2 className="mt-0.5 flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              <ShieldCheck size={14} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              Verifikasi & antrean pasien
            </h2>
            <p className="mt-1 max-w-[620px] text-[12px] leading-relaxed text-muted">
              Cari kode booking atau pindai QR tiket untuk check-in. Booking mandiri yang dibuat
              pasien hari ini otomatis muncul pada tabel antrean di bawah.
            </p>
          </div>
          <span className="rounded-sm border border-border bg-surface-alt px-2.5 py-1 text-[11px] text-muted">
            {today.length} booking hari ini
          </span>
        </div>
        <ol className="mt-3 grid gap-2 text-[11px] leading-relaxed text-muted sm:grid-cols-3">
          <li className="flex gap-2 rounded-sm border border-border bg-bg px-2.5 py-2">
            <span className="font-mono text-brand">01</span>
            Pindai QR / cari kode tiket pasien.
          </li>
          <li className="flex gap-2 rounded-sm border border-border bg-bg px-2.5 py-2">
            <span className="font-mono text-brand">02</span>
            Lengkapi data identitas bila ditandai belum verifikasi.
          </li>
          <li className="flex gap-2 rounded-sm border border-border bg-bg px-2.5 py-2">
            <span className="font-mono text-brand">03</span>
            Check-in agar pasien masuk ruang tunggu dokter.
          </li>
        </ol>
      </section>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
        <Kpi
          label="Total Bookings Today"
          value={today.length}
          hint="Termasuk walk-in"
          icon={<CalendarDays size={14} strokeWidth={1.7} />}
          delay="anim-delay-1"
        />
        <Kpi
          label="Checked-In / Waiting"
          value={waiting}
          hint="Menunggu di ruang tunggu"
          icon={<Users size={14} strokeWidth={1.7} />}
          delay="anim-delay-2"
        />
        <Kpi
          label="In Consultation"
          value={inRoom}
          hint="Di ruang konsultasi"
          icon={<Stethoscope size={14} strokeWidth={1.7} />}
          delay="anim-delay-3"
        />
        <Kpi
          label="Walk-In Slots Left"
          value={slotsLeft}
          hint="Slot 30 menit tersisa"
          icon={<DoorOpen size={14} strokeWidth={1.7} />}
          delay="anim-delay-4"
        />
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col justify-between gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline sm:flex-row sm:items-center">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Quick action</p>
            <p className="mt-0.5 text-[13px] text-ink">
              Daftarkan pasien baru atau buat antrean untuk pasien yang sudah terdaftar.
            </p>
          </div>
          <button
            type="button"
            onClick={openWalkIn}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
          >
            <UserPlus size={15} strokeWidth={1.7} aria-hidden="true" />
            Daftarkan Pasien
          </button>
        </div>

        <form onSubmit={submitVerify} className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Cari Booking / No. RM
            </span>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search
                  size={15}
                  strokeWidth={1.6}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  value={verify}
                  onChange={(event) => setVerify(event.target.value.toUpperCase())}
                  placeholder="DV-001 atau RM-081226-001"
                  className={`${inputClass} h-11 pl-9 font-mono tabular-nums sm:h-10`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => setScanOpen(true)}
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
                >
                  <ScanLine size={15} strokeWidth={1.8} aria-hidden="true" />
                  Scan QR
                </button>
                <button
                  type="submit"
                  className="h-11 shrink-0 rounded-sm border border-border bg-surface px-4 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
                >
                  Verifikasi
                </button>
              </div>
            </div>
            <span className="mt-1.5 block text-[10px] leading-relaxed text-muted">
              Pindai QR tiket untuk check-in, atau ketik kode antrean, No. RM, atau No. HP.
            </span>
          </label>

          {verifyResult?.tone === 'ok' && (
            <div className="mt-3 rounded-md border border-border bg-surface-alt p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ok-bg text-ok-ink">
                    <CheckCircle2 size={16} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-ok-ink">Data pasien ditemukan</p>
                    <p className="text-[10px] leading-snug text-muted">
                      Cocokkan identitas, lalu check-in atau lengkapi data.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVerifyMasked((current) => !current)}
                  aria-label={verifyMasked ? 'Tampilkan data pasien' : 'Sembunyikan data pasien'}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-muted hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {verifyMasked ? <EyeOff size={14} strokeWidth={1.7} /> : <Eye size={14} strokeWidth={1.7} />}
                </button>
              </div>

              {(() => {
                const person = verifyResult.patient;
                const booking = verifyResult.booking;
                const name = booking?.name ?? person?.name ?? '—';
                const phone = booking?.phone ?? person?.phone ?? '—';
                const rmCode = booking?.rm ?? person?.rm ?? '—';
                const dob = booking?.dob ?? person?.birthDate;
                const nik = booking?.nik ?? person?.nik;
                return (
                  <dl className="mt-1.5 grid gap-1 text-[11px] sm:grid-cols-2">
                    <div>
                      <dt className="text-muted">Nama</dt>
                      <dd className="text-ink">{verifyMasked ? maskName(name) : name}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">No. RM</dt>
                      <dd className="font-mono tabular-nums text-ink">{rmCode}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">No. HP</dt>
                      <dd className="font-mono tabular-nums text-ink">
                        {verifyMasked ? maskPhone(phone) : phone}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Tanggal lahir</dt>
                      <dd className="font-mono tabular-nums text-ink">
                        {verifyMasked ? maskBirthDate(dob) : dob || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Umur</dt>
                      <dd className="tabular-nums text-ink">{ageDetail(dob)}</dd>
                    </div>
                    {nik && (
                      <div>
                        <dt className="text-muted">NIK</dt>
                        <dd className="font-mono tabular-nums text-ink">{verifyMasked ? maskNik(nik) : nik}</dd>
                      </div>
                    )}
                  </dl>
                );
              })()}

              {(() => {
                const list = [
                  ...(verifyResult.bookings ?? (verifyResult.booking ? [verifyResult.booking] : [])),
                ].sort(
                  (a, b) =>
                    Number(dateOfBooking(b) === todayIso()) -
                      Number(dateOfBooking(a) === todayIso()) ||
                    dateOfBooking(b).localeCompare(dateOfBooking(a)) ||
                    b.time.localeCompare(a.time),
                );
                const todayBooking = list.find(
                  (booking) => dateOfBooking(booking) === todayIso(),
                );
                return (
                  <div className="mt-2 border-t border-border pt-2">
                    {list.length > 0 && (
                      <>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                          Daftar booking ({list.length})
                        </p>
                        <ul className="scroll-slim mt-1.5 max-h-[168px] space-y-1 overflow-y-auto">
                          {list.map((booking) => {
                            const isToday = dateOfBooking(booking) === todayIso();
                            return (
                              <li
                                key={booking.code}
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-sm border px-2 py-1.5 text-[11px] ${
                                  booking.code === highlight
                                    ? 'border-brand bg-sand'
                                    : 'border-border bg-surface'
                                }`}
                              >
                                <span className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono tabular-nums text-ink">
                                    {booking.code}
                                  </span>
                                  <BookingStatusPill status={booking.status} />
                                  <span className={isToday ? 'text-ink' : 'text-muted'}>
                                    {isToday
                                      ? 'Hari ini'
                                      : formatDateLong(dateOfBooking(booking), 'id')}
                                  </span>
                                  <span className="font-mono tabular-nums text-muted">
                                    {formatTime(booking.time)} · {booking.category}
                                  </span>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {todayBooking?.category === 'Resep' ? (
                        <>
                          <span className="rounded-sm bg-warn-bg px-1.5 py-0.5 text-[10px] font-medium text-warn-ink">
                            {todayBooking.prescriptionVerified
                              ? 'Resep terverifikasi · di apotek'
                              : 'Menunggu verifikasi resep'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setRxTarget(todayBooking)}
                            className="inline-flex h-9 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                          >
                            <FileImage size={12} strokeWidth={1.8} aria-hidden="true" />
                            Lihat Resep
                          </button>
                        </>
                      ) : todayBooking?.profileIncomplete ? (
                        <>
                          <span className="rounded-sm bg-warn-bg px-1.5 py-0.5 text-[10px] font-medium text-warn-ink">
                            Data belum lengkap
                          </span>
                          <button
                            type="button"
                            onClick={() => openCompleteProfile(todayBooking, { checkIn: true })}
                            className="h-9 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand"
                          >
                            Lengkapi &amp; Check In
                          </button>
                        </>
                      ) : todayBooking?.status === 'Booked' ? (
                        <button
                          type="button"
                          onClick={() => checkInBooking(todayBooking)}
                          className="inline-flex h-9 items-center gap-1 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand"
                        >
                          <CheckCircle2 size={13} strokeWidth={1.9} aria-hidden="true" />
                          Check In Sekarang
                        </button>
                      ) : todayBooking &&
                        (todayBooking.status === 'Checked-In' || todayBooking.status === 'In Room') ? (
                        <span className="inline-flex items-center gap-1 rounded-sm bg-ok-bg px-2 py-1 text-[10px] font-medium text-ok-ink">
                          <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />
                          Sudah check-in · siap dipanggil
                        </span>
                      ) : todayBooking?.status === 'Completed' ? (
                        <span className="rounded-sm bg-surface-alt px-2 py-1 text-[10px] font-medium text-muted">
                          Kunjungan sudah selesai
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyResult(null);
                          setVerify('');
                          setHighlight(null);
                          setScanOpen(true);
                        }}
                        className="inline-flex h-9 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        <ScanLine size={13} strokeWidth={1.9} aria-hidden="true" />
                        Scan Pasien Lain
                      </button>
                      {!todayBooking && (
                        <>
                          <span className="text-[11px] text-muted">Belum ada antrean hari ini.</span>
                          {verifyResult.patient && (
                            <button
                              type="button"
                              onClick={() => {
                                selectPatient(verifyResult.patient!);
                                setPatientMode('existing');
                                setWalkOpen(true);
                              }}
                              className="h-9 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                            >
                              Buat antrean
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {verifyResult?.tone === 'error' && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-danger-ink">{verifyResult.message}</p>
          )}
        </form>
      </div>

      <div className="space-y-2">
        {activeCall?.status === 'pending' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-warn-bg px-3 py-2 text-[11px] text-warn-ink">
            <span>
              Menunggu validasi dokter: <span className="font-mono tabular-nums">{activeCall.code}</span>{' '}
              · {activeCall.name}
            </span>
            <span className="text-[10px] uppercase tracking-[0.06em]">Belum dipanggil ke layar</span>
          </div>
        )}
        {activeCall?.status === 'rejected' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-danger-bg px-3 py-2 text-[11px] text-danger-ink">
            <span>
              Panggilan <span className="font-mono tabular-nums">{activeCall.code}</span> ditolak dokter
              {activeCall.reason ? `: ${activeCall.reason}` : '.'}
            </span>
            <button
              type="button"
              onClick={() => clearActiveCall()}
              className="h-7 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
            >
              Tutup
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            <ListOrdered size={13} strokeWidth={1.8} aria-hidden="true" /> Live queue
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                size={13}
                strokeWidth={1.8}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                value={queueQuery}
                onChange={(event) => {
                  setQueueQuery(event.target.value);
                  queuePage.setPage(1);
                }}
                placeholder="Cari antrean…"
                aria-label="Cari antrean hari ini"
                className="h-8 w-[180px] rounded-sm border border-border bg-surface pl-8 pr-2 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setObatName('');
                setObatPhone('');
                setObatError('');
                setObatTicket(null);
                setObatOpen(true);
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
            >
              <FlaskConical size={12} strokeWidth={1.8} aria-hidden="true" />
              Tembus Obat Mandiri
            </button>
            <RefreshButton />
            <span className="rounded-sm border border-border bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
              {queue.length} pasien
            </span>
          </div>
        </div>
        {queue.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12px] text-muted">
            {today.length === 0
              ? 'Belum ada booking hari ini. Booking mandiri pasien akan tampil di sini setelah tersinkron.'
              : 'Tidak ada antrean yang cocok dengan pencarian.'}
          </p>
        ) : null}
        <TablePagination
          page={queuePage.page}
          pageCount={queuePage.pageCount}
          start={queuePage.start}
          end={queuePage.end}
          total={queue.length}
          onPageChange={queuePage.setPage}
          noun="antrean"
        />
        <div className="scroll-slim hidden overflow-x-auto rounded-md border border-border bg-surface shadow-hairline md:block">
        <table className="w-full min-w-[820px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
              <th className="px-4 py-3 font-semibold">Queue ID</th>
              <th className="px-4 py-3 font-semibold">Patient</th>
              <th className="px-4 py-3 font-semibold">Phone</th>
              <th className="px-4 py-3 font-semibold">Visit Type</th>
              <th className="px-4 py-3 font-semibold">Time</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleQueue.map((booking) => {
              const masked = maskOverrides[booking.code] ?? booking.category === 'Kelamin';
              const isHighlighted = highlight === booking.code;
              return (
                <tr
                  key={booking.code}
                  className={`border-b border-border transition-colors last:border-b-0 hover:bg-surface-alt ${
                    isHighlighted ? 'bg-sand' : ''
                  } ${booking.status === 'Completed' ? 'opacity-70' : ''}`}
                >
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-ink">{booking.code}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] text-ink">{masked ? maskName(booking.name) : booking.name}</span>
                      {booking.rm && (
                        <span className="font-mono text-[11px] tabular-nums text-muted">{booking.rm}</span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setMaskOverrides((current) => ({ ...current, [booking.code]: !masked }))
                        }
                        aria-label={masked ? `Tampilkan nama ${booking.code}` : `Sembunyikan nama ${booking.code}`}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                      >
                        {masked ? <EyeOff size={13} strokeWidth={1.7} /> : <Eye size={13} strokeWidth={1.7} />}
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-muted">{booking.phone}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-sm border border-border bg-bg px-2 py-0.5 text-[11px] text-ink">
                      {booking.category}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-ink">{booking.time}</td>
                  <td className="px-4 py-3">
                    <BookingStatusPill status={booking.status} />
                    {booking.profileIncomplete && booking.category !== 'Resep' && (
                      <span className="mt-1 block rounded-sm bg-warn-bg px-1.5 py-0.5 text-center text-[9px] font-medium uppercase tracking-[0.05em] text-warn-ink">
                        Belum verifikasi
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
                        {booking.prescriptionVerified ? 'Di apotek' : 'Cek resep'}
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
                          Lihat Resep
                        </button>
                      )}
                      {booking.status === 'Booked' && booking.category === 'Resep' && !booking.prescriptionVerified && (
                        <button
                          type="button"
                          onClick={() => setRxTarget(booking)}
                          className="h-9 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover"
                        >
                          Verifikasi Resep
                        </button>
                      )}
                      {booking.status === 'Booked' && booking.category !== 'Resep' && (
                        <button
                          type="button"
                          onClick={() => checkInBooking(booking)}
                          className={`h-8 rounded-sm border px-2.5 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                            booking.profileIncomplete
                              ? 'border-brand bg-brand text-white hover:bg-brand-hover'
                              : 'border-border bg-surface text-ink hover:bg-sand'
                          }`}
                        >
                          {booking.profileIncomplete ? 'Verifikasi Data' : 'Check In'}
                        </button>
                      )}
                      {booking.status === 'Checked-In' && (
                        <button
                          type="button"
                          onClick={() => setCallTarget(booking)}
                          className="inline-flex h-9 items-center gap-1 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover"
                        >
                          <Megaphone size={12} strokeWidth={1.8} aria-hidden="true" />
                          Panggil
                        </button>
                      )}
                      {booking.status === 'In Room' && (
                        <span className="text-[11px] text-muted">Di ruang</span>
                      )}
                      {booking.status === 'Completed' && (
                        <span className="text-[11px] text-muted">Selesai</span>
                      )}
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
                              className="h-9 rounded-sm bg-danger-bg px-2.5 text-[11px] font-medium text-danger-ink hover:opacity-80"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCode(null)}
                              className="h-7 rounded-sm px-2 text-[11px] text-muted hover:text-ink"
                            >
                              Tidak
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmCode(booking.code)}
                            className="h-7 rounded-sm px-2 text-[11px] text-muted hover:text-danger-ink"
                          >
                            Cancel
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

        <ul className="space-y-2 md:hidden">
          {visibleQueue.map((booking) => {
            const masked = maskOverrides[booking.code] ?? booking.category === 'Kelamin';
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
                        Belum verifikasi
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
                        {booking.prescriptionVerified ? 'Di apotek' : 'Cek resep'}
                      </span>
                    )}
                    <BookingStatusPill status={booking.status} />
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="text-[13px] text-ink">{masked ? maskName(booking.name) : booking.name}</span>
                  <button
                    type="button"
                    onClick={() => setMaskOverrides((current) => ({ ...current, [booking.code]: !masked }))}
                    aria-label={masked ? `Tampilkan nama ${booking.code}` : `Sembunyikan nama ${booking.code}`}
                    className="flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-surface-alt hover:text-ink"
                  >
                    {masked ? <EyeOff size={13} strokeWidth={1.7} /> : <Eye size={13} strokeWidth={1.7} />}
                  </button>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
                  {booking.rm && (
                    <>
                      <span className="font-mono tabular-nums">{booking.rm}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span className="font-mono tabular-nums">{booking.phone}</span>
                  <span aria-hidden="true">·</span>
                  <span>{booking.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{booking.time}</span>
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
                  {booking.status === 'Checked-In' && (
                    <button
                      type="button"
                      onClick={() => setCallTarget(booking)}
                      className="inline-flex h-9 items-center gap-1 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover"
                    >
                      <Megaphone size={12} strokeWidth={1.8} aria-hidden="true" />
                      Panggil
                    </button>
                  )}
                  {booking.category === 'Resep' && (
                    <button
                      type="button"
                      onClick={() => setRxTarget(booking)}
                      className="inline-flex h-9 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      <FileImage size={12} strokeWidth={1.8} aria-hidden="true" />
                      Lihat Resep
                    </button>
                  )}
                  {booking.status === 'Booked' && booking.category === 'Resep' && !booking.prescriptionVerified && (
                    <button
                      type="button"
                      onClick={() => setRxTarget(booking)}
                      className="h-9 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover"
                    >
                      Verifikasi Resep
                    </button>
                  )}
                  {booking.status === 'Booked' && booking.category !== 'Resep' && (
                    <button
                      type="button"
                      onClick={() => checkInBooking(booking)}
                      className={`h-9 rounded-sm border px-2.5 text-[11px] font-medium ${
                        booking.profileIncomplete
                          ? 'border-brand bg-brand text-white hover:bg-brand-hover'
                          : 'border-border bg-surface text-ink hover:bg-sand'
                      }`}
                    >
                      {booking.profileIncomplete ? 'Verifikasi Data' : 'Check In'}
                    </button>
                  )}
                  {booking.status === 'In Room' && (
                    <span className="text-[11px] text-muted">Di ruang</span>
                  )}
                  {booking.status === 'Completed' && <span className="text-[11px] text-muted">Selesai</span>}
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
                          Ya
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCode(null)}
                          className="h-7 rounded-sm px-2 text-[11px] text-muted"
                        >
                          Tidak
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmCode(booking.code)}
                        className="h-7 rounded-sm px-2 text-[11px] text-muted hover:text-danger-ink"
                      >
                        Cancel
                      </button>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <Drawer
        open={walkOpen}
        onClose={closeDrawer}
        eyebrow="Register"
        title={patientMode === 'member' ? 'Daftarkan Member' : 'Daftarkan Pasien'}
        widthClass="sm:w-[520px]"
        footer={
          generated ? (
            <button
              type="button"
              onClick={closeDrawer}
              className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              Selesai
            </button>
          ) : (patientMode === 'new' || patientMode === 'member') && savedPatient ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={closeDrawer}
                className="h-10 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                Simpan Saja
              </button>
              <button
                type="button"
                onClick={generateQueue}
                className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                Lanjut Ambil Nomor
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={patientMode === 'new' || patientMode === 'member' ? saveNewPatient : generateQueue}
              disabled={patientMode === 'existing' && !selectedPatient}
              className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50"
            >
              {patientMode === 'member'
                ? 'Simpan Member'
                : patientMode === 'new'
                  ? 'Simpan Pasien'
                  : 'Generate Antrean'}
            </button>
          )
        }
      >
        <div className="space-y-4">
          {generated ? (
            <>
              <div className="rounded-md border border-brand bg-sand p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-sand-ink">Nomor antrean</p>
                <p className="mt-1 font-mono text-[30px] font-semibold leading-none tabular-nums text-ink">
                  {generated.code}
                </p>
                <p className="mt-2 text-[13px] font-medium text-ink">{generated.name}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border pt-2 text-[11px] sm:grid-cols-4">
                  <div>
                    <dt className="text-muted">
                      {generated.rm?.startsWith('MB-') ? 'No. Member' : 'No. RM'}
                    </dt>
                    <dd className="truncate font-mono tabular-nums text-ink">{generated.rm}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Tanggal</dt>
                    <dd className="text-ink">Hari ini</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Jam</dt>
                    <dd className="font-mono tabular-nums text-ink">{generated.time}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Tujuan</dt>
                    <dd className="truncate text-ink">{generated.category}</dd>
                  </div>
                </dl>
              </div>
              <p className="flex items-start gap-1.5 rounded-sm border border-border bg-surface p-3 text-[12px] leading-relaxed text-ink">
                <CheckCircle2 size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
                Data pasien sudah tersimpan dan nomor antrean sudah dibuat.
              </p>
            </>
          ) : (
            <>
              <Segmented
                ariaLabel="Jenis pasien"
                value={patientMode}
                onChange={switchMode}
                options={PATIENT_MODE_OPTIONS}
                className="w-full"
              />
              {patientMode === 'existing' && (
          <div className="rounded-md border border-border bg-surface-alt p-3">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Cari pasien lama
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
                  placeholder="Nama, No. RM, No. Member, No. HP, atau alamat"
                  aria-label="Cari pasien lama"
                />
              </div>
            </label>
            {patientQuery.trim().length >= 2 && (
              <ul className="mt-2 space-y-1">
                {patientResults.length === 0 ? (
                  <li className="text-[11px] text-muted">
                    Tidak ada data cocok. Isi formulir di bawah untuk pasien baru.
                  </li>
                ) : (
                  patientResults.map((patient) => (
                    <li key={patient.rm}>
                      <button
                        type="button"
                        onClick={() => selectPatient(patient)}
                        className="flex w-full items-center justify-between gap-2 rounded-sm border border-border bg-surface px-2.5 py-2 text-left hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] text-ink">{patient.name}</span>
                          <span className="block font-mono text-[11px] tabular-nums text-muted">
                            {patient.memberNo ?? patient.rm} · {patient.phone}
                            {patient.birthDate ? ` · ${patient.birthDate}` : ''}
                          </span>
                          <span className="block truncate text-[11px] text-muted">
                            {patient.address || 'Alamat belum diisi'}
                          </span>
                        </span>
                        <span className="shrink-0 text-[11px] text-brand">Gunakan</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
            {selectedPatient && (
              <p className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ok-ink">
                <span>
                  Terpilih · {selectedPatient.name} · {selectedPatient.memberNo ?? selectedPatient.rm}
                </span>
                <button
                  type="button"
                  onClick={resetPatientDraft}
                  className="shrink-0 text-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  Ganti
                </button>
              </p>
            )}
          </div>
              )}

              {(patientMode === 'new' || patientMode === 'member') && savedPatient && (
                <div className="rounded-md border border-border bg-surface-alt p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-ok-ink">
                    <CheckCircle2 size={13} strokeWidth={1.8} aria-hidden="true" />
                    {savedPatient.memberNo ? 'Member tersimpan' : 'Pasien tersimpan'}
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
                  {savedPatient.memberNo && savedPatient.rm === savedPatient.memberNo && (
                    <div className="mt-2 border-t border-border pt-2">
                      <label className="block text-[11px] font-medium text-ink">Hubungkan No. RM</label>
                      <div className="mt-1 flex gap-2">
                        <input
                          value={linkRm}
                          onChange={(event) => {
                            setLinkRm(formatRmInput(event.target.value));
                            setLinkError('');
                          }}
                          placeholder="RM-081226-007"
                          className={`${inputClass} h-9 font-mono uppercase tabular-nums`}
                        />
                        <button
                          type="button"
                          onClick={linkSavedMemberRm}
                          className="h-9 shrink-0 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
                        >
                          Hubungkan
                        </button>
                      </div>
                      {linkError && <p className="mt-1 text-[11px] text-danger-ink">{linkError}</p>}
                    </div>
                  )}
                </div>
              )}

              {(patientMode === 'new' || patientMode === 'member' || selectedPatient) && (
                <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2" data-field="name">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  Nama Lengkap <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('name')} />
              </span>
              <input
                value={form.name}
                onChange={(event) => setField('name', event.target.value)}
                className={inputClass}
                placeholder="Nama sesuai identitas"
                required
              />
            </label>

            {patientMode !== 'member' && (
              <div className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">No. RM (otomatis)</span>
                <div className="flex h-10 items-center justify-between gap-2 rounded-sm border border-border bg-surface-alt px-3">
                  <span className="font-mono text-[13px] tabular-nums text-ink">
                    {activePatient?.rm || (patientMode === 'new' ? nextPatientRm() : '—')}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted">Dibuat sistem</span>
                </div>
              </div>
            )}

            {(patientMode === 'member' || activePatient?.memberNo) && (
              <div className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  No. Member (otomatis)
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
                  Tempat Lahir <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('birthPlace')} />
              </span>
              <input
                value={form.birthPlace}
                onChange={(event) => setField('birthPlace', event.target.value)}
                className={inputClass}
                placeholder="Kota kelahiran"
              />
            </label>

            <div className="block" data-field="birthDate">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  Tanggal Lahir <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('birthDate')} />
              </span>
              <DateField
                value={form.birthDate || null}
                onChange={(iso) => setField('birthDate', iso ?? '')}
                max={todayIso()}
                placeholder="Pilih tanggal lahir"
                ariaLabel="Tanggal lahir"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-ink">Umur</span>
              <div className="flex h-10 items-center rounded-sm border border-border bg-surface-alt px-3 font-mono text-[13px] tabular-nums text-muted">
                {ageDetail(form.birthDate)}
              </div>
            </div>

            <SexField
              field="sex"
              value={form.sex}
              onChange={(value) => setField('sex', value)}
              error={walkSexError}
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
                inputMode="numeric"
                maxLength={16}
                className={`${inputClass} font-mono tabular-nums`}
                placeholder="16 digit NIK"
              />
            </label>

            <label className="block sm:col-span-2" data-field="phone">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  No. HP <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('phone')} />
              </span>
              <input
                value={form.phone}
                onChange={(event) => setField('phone', digitsOnly(event.target.value))}
                inputMode="tel"
                maxLength={13}
                className={`${inputClass} font-mono tabular-nums`}
                placeholder="0812xxxxxxx"
              />
            </label>

            <label className="block sm:col-span-2" data-field="address">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  Alamat <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('address')} />
              </span>
              <textarea
                rows={2}
                value={form.address}
                onChange={(event) => setField('address', event.target.value)}
                className="w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                placeholder="Alamat domisili"
              />
            </label>

            <label className="block" data-field="occupation">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  Pekerjaan <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('occupation')} />
              </span>
              <input
                value={form.occupation}
                onChange={(event) => setField('occupation', event.target.value)}
                className={inputClass}
                placeholder="Pekerjaan"
              />
            </label>

            <div data-field="maritalStatus">
              <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
                <span>
                  Status Perkawinan <RequiredMark />
                </span>
                <FieldBadge show={walkInvalidFields.includes('maritalStatus')} />
              </span>
              <Select
                value={form.maritalStatus || null}
                options={MARITAL_OPTIONS}
                onChange={(value) => setField('maritalStatus', value)}
                placeholder="Pilih status"
                ariaLabel="Status perkawinan"
              />
            </div>
          </div>

          <div data-field="category">
            <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
              <span>
                Tujuan kunjungan <RequiredMark />
              </span>
              <FieldBadge show={walkInvalidFields.includes('category')} />
            </span>
            <Segmented
              ariaLabel="Tujuan kunjungan"
              value={walkCategory}
              onChange={(value) => {
                setWalkCategory(value as VisitCategory);
                setWalkInvalidFields((current) => current.filter((field) => field !== 'category'));
              }}
              options={VISIT_OPTIONS}
              className="w-full"
            />
            {!walkCategory && (
              <span className="mt-1 block text-[10px] text-muted">Pilih salah satu tujuan kunjungan.</span>
            )}
          </div>

          <label className="block" data-field="concern">
            <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-ink">
              <span>
                Keluhan <RequiredMark />
              </span>
              <FieldBadge show={walkInvalidFields.includes('concern')} />
            </span>
            <textarea
              rows={3}
              value={walkConcern}
              onChange={(event) => {
                setWalkConcern(event.target.value);
                setWalkInvalidFields((current) => current.filter((field) => field !== 'concern'));
              }}
              className="w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              placeholder="Keluhan utama pasien"
            />
          </label>
                </>
              )}

            </>
          )}

          {walkError && <p className="text-[11px] text-danger-ink">{walkError}</p>}
        </div>
      </Drawer>

      <Drawer
        open={completeTarget !== null}
        onClose={() => {
          setCompleteTarget(null);
          setCompleteCheckIn(false);
          setCompleteError('');
          setCompleteSexError('');
        }}
        eyebrow={completeCheckIn ? 'Verifikasi pasien daftar mandiri' : 'Data pasien'}
        title="Verifikasi & Lengkapi Data"
        widthClass="sm:w-[560px]"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setCompleteTarget(null);
                setCompleteCheckIn(false);
                setCompleteError('');
                setCompleteSexError('');
              }}
              className="h-11 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={saveCompleteProfile}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-10"
            >
              <ShieldCheck size={15} strokeWidth={1.8} aria-hidden="true" />
              {completeCheckIn ? 'Verifikasi & Check In' : 'Simpan Data'}
            </button>
          </div>
        }
      >
        {completeTarget && (
          <div className="space-y-4">
            <div className="rounded-sm border border-border bg-surface-alt p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                Booking online · data belum lengkap
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink">
                <span className="font-mono tabular-nums">{completeTarget.code}</span>
                <span aria-hidden="true">·</span>
                <span>{completeTarget.name}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{completeTarget.phone}</span>
                <span aria-hidden="true">·</span>
                <span>{formatTime(completeTarget.time)} WIB</span>
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">
                Cocokkan dengan KTP pasien. Setelah diverifikasi, pasien masuk antrean dokter dan
                bisa dipanggil.
              </p>
              <p className="mt-1.5 rounded-sm bg-surface px-2 py-1 text-[10px] leading-relaxed text-muted">
                Semua kolom bertanda <span className="text-danger-ink">*</span> wajib diisi.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted sm:col-span-2">
                Identitas pasien
              </p>
              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  Nama Lengkap <RequiredMark />
                </span>
                <input
                  value={completeForm.name}
                  onChange={(event) => setCompleteField('name', event.target.value)}
                  className={inputClass}
                  placeholder="Nama sesuai identitas"
                  autoFocus
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  NIK <RequiredMark />
                </span>
                <input
                  value={completeForm.nik}
                  onChange={(event) => setCompleteField('nik', digitsOnly(event.target.value, 16))}
                  inputMode="numeric"
                  maxLength={16}
                  className={`${inputClass} font-mono tabular-nums`}
                  placeholder="16 digit NIK"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  Tempat Lahir <RequiredMark />
                </span>
                <input
                  value={completeForm.birthPlace}
                  onChange={(event) => setCompleteField('birthPlace', event.target.value)}
                  className={inputClass}
                  placeholder="Kota kelahiran"
                />
              </label>

              <div className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  Tanggal Lahir <RequiredMark />
                </span>
                <DateField
                  value={completeForm.birthDate || null}
                  onChange={(iso) => setCompleteField('birthDate', iso ?? '')}
                  max={todayIso()}
                  placeholder="Pilih tanggal lahir"
                  ariaLabel="Tanggal lahir"
                />
              </div>

              <div className="sm:col-span-2">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">Umur</span>
                <div className="flex h-10 items-center rounded-sm border border-border bg-surface-alt px-3 font-mono text-[12px] tabular-nums text-ink">
                  {ageDetail(completeForm.birthDate)}
                </div>
              </div>

              <SexField
                value={completeForm.sex}
                onChange={(value) => setCompleteField('sex', value)}
                error={completeSexError}
              />

              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted sm:col-span-2">
                Kontak & domisili
              </p>
              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  No. HP <RequiredMark />
                </span>
                <input
                  value={completeForm.phone}
                  onChange={(event) => setCompleteField('phone', digitsOnly(event.target.value))}
                  inputMode="tel"
                  maxLength={13}
                  className={`${inputClass} font-mono tabular-nums`}
                  placeholder="0812xxxxxxx"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  Alamat <RequiredMark />
                </span>
                <textarea
                  rows={2}
                  value={completeForm.address}
                  onChange={(event) => setCompleteField('address', event.target.value)}
                  className="w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  placeholder="Alamat domisili"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  Pekerjaan <RequiredMark />
                </span>
                <input
                  value={completeForm.occupation}
                  onChange={(event) => setCompleteField('occupation', event.target.value)}
                  className={inputClass}
                  placeholder="Pekerjaan"
                />
              </label>

              <div>
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  Status Perkawinan <RequiredMark />
                </span>
                <Select
                  value={completeForm.maritalStatus || null}
                  options={MARITAL_OPTIONS}
                  onChange={(value) => setCompleteField('maritalStatus', value)}
                  placeholder="Pilih status"
                  ariaLabel="Status perkawinan"
                />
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
        eyebrow="Resep online"
        title="Verifikasi Resep"
        widthClass="sm:w-[560px]"
        footer={
          rxTarget ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setRxTarget(null)}
                className="h-10 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={rxTarget.prescriptionVerified}
                onClick={() => {
                  verifyPrescription(rxTarget.code);
                  pushToast(`${rxTarget.code} diverifikasi & dikirim ke apotek.`);
                  setRxTarget(null);
                }}
                className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {rxTarget.prescriptionVerified ? 'Sudah dikirim ke apotek' : 'Verifikasi & Kirim ke Apotek'}
              </button>
            </div>
          ) : null
        }
      >
        {rxTarget && (
          <div className="space-y-4">
            <div className="rounded-sm border border-border bg-surface-alt p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {rxTarget.prescriptionVerified ? 'Resep terverifikasi' : 'Menunggu verifikasi resep'}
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
              <div className="overflow-hidden rounded-sm border border-border">
                <img
                  src={rxTarget.prescription.photo}
                  alt={`Foto resep ${rxTarget.code}`}
                  className="max-h-[420px] w-full bg-surface-alt object-contain"
                />
                <p className="border-t border-border px-2.5 py-2 text-[10px] text-muted">
                  {rxTarget.prescription.photoName}
                </p>
              </div>
            ) : (
              <p className="rounded-sm border border-border bg-surface p-3 text-[12px] text-muted">
                Foto resep tidak tersedia.
              </p>
            )}

            <p className="text-[11px] leading-relaxed text-muted">
              Cocokkan foto dengan resep asli yang dibawa pasien. Setelah diverifikasi, resep
              langsung masuk antrean apoteker.
            </p>
          </div>
        )}
      </Drawer>

      <QrScanDrawer
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetected={(raw) => {
          runVerify(raw, true);
          setScanOpen(false);
        }}
      />

      <Drawer
        open={callTarget !== null}
        onClose={() => setCallTarget(null)}
        eyebrow="Register"
        title="Konfirmasi panggilan"
        widthClass="sm:w-[400px]"
        footer={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCallTarget(null)}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={callBusy}
              onClick={() => void sendCallRequest()}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {callBusy ? 'Mengirim…' : 'Kirim ke Dokter'}
            </button>
          </div>
        }
      >
        {callTarget && (
          <div className="space-y-3">
            <p className="text-[12px] leading-relaxed text-muted">
              Permintaan akan dikirim ke dokter untuk divalidasi. Panggilan baru diumumkan di
              layar antrean setelah dokter menyetujuinya.
            </p>
            <div className="rounded-sm border border-border bg-surface-alt p-3">
              <p className="font-mono text-[11px] tabular-nums text-muted">{callTarget.code}</p>
              <p className="mt-0.5 text-[13px] font-medium text-ink">{callTarget.name}</p>
              <p className="mt-0.5 text-[11px] text-muted">
                {callTarget.category} · {formatTime(callTarget.time)} WIB
              </p>
            </div>
          </div>
        )}
      </Drawer>

      <Drawer
        open={obatOpen}
        onClose={() => setObatOpen(false)}
        eyebrow="Register"
        title="Tembus Obat Mandiri"
        widthClass="sm:w-[420px]"
        footer={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setObatOpen(false)}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={submitObatMandiri}
              className="inline-flex h-10 flex-1 items-center justify-center rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
            >
              Ambil Nomor Antrean
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[12px] leading-relaxed text-muted">
            Untuk pasien yang hanya menebus obat tanpa konsultasi. Hanya nomor antrean yang dibuat
            — tanpa No. RM dan tanpa rekam medis — dan pasien langsung check-in.
          </p>

          {obatTicket ? (
            <div className="rounded-sm border border-border bg-surface-alt p-4 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                Nomor antrean
              </p>
              <p className="mt-1 font-mono text-[24px] font-semibold tabular-nums text-ink">
                {obatTicket.code}
              </p>
              <p className="mt-1 text-[11px] text-muted">
                {obatTicket.name} · {formatTime(obatTicket.time)} WIB · sudah check-in
              </p>
              <button
                type="button"
                onClick={() => setObatTicket(null)}
                className="mt-3 inline-flex h-8 items-center rounded-sm border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-sand"
              >
                Buat antrean lain
              </button>
            </div>
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Nama pasien
                </span>
                <input
                  value={obatName}
                  onChange={(event) => {
                    setObatName(event.target.value);
                    setObatError('');
                  }}
                  placeholder="Nama pasien"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  No. HP
                </span>
                <input
                  value={obatPhone}
                  onChange={(event) => {
                    setObatPhone(event.target.value.replace(/[^\d+\s-]/g, ''));
                    setObatError('');
                  }}
                  inputMode="tel"
                  placeholder="08xxxxxxxxxx"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              {obatError && <p className="text-[11px] text-danger-ink">{obatError}</p>}
            </>
          )}
        </div>
      </Drawer>

      <ToastHost />
    </div>
  );
}
