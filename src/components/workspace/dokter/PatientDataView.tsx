import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useStore } from '@nanostores/react';
import { Archive, CalendarDays, ClipboardList, Eye, IdCard, Pencil, Plus, RotateCcw, Search, Trash2, Users } from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Select from '../../ui/react/Select';
import Drawer from '../../ui/react/Drawer';
import RefreshButton from '../../ui/react/RefreshButton';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import type { MedicalRecord } from '../../../stores/clinic';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import RecordDocumentModal from './RecordDocumentModal';
import ClinicalPhotoLightbox from '../../ui/react/ClinicalPhotoLightbox';
import ClinicalPhotoThumb from '../../ui/react/ClinicalPhotoThumb';
import { clinicalPhotoItems, type ClinicalPhotoItem } from '../../../lib/clinicalPhotos';
import { DEEP_LINK_EVENT, type DeepLinkIntent } from '../../../lib/deepLink';
import {
  $bookings,
  $medicalRecords,
  $patients,
  addPatient,
  findPatientByNik,
  findPatientByPhone,
  restorePatient,
  softDeletePatient,
  updatePatient,
} from '../../../stores/clinic';
import { useI18n } from '../../../lib/i18n';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { dateOfBooking, type Booking, type Patient } from '../../../stores/seed';
import { ageDetail } from '../../../lib/format';
import { formatDateLong } from '../../../lib/date';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const sexLabel = (sex: Patient['sex']) =>
  sex === 'P' ? 'Perempuan' : sex === 'L' ? 'Laki-laki' : '—';

const SEX_OPTIONS = [
  { value: '', label: '—' },
  { value: 'P', label: 'Perempuan' },
  { value: 'L', label: 'Laki-laki' },
];

const MARITAL_OPTIONS = [
  { value: '', label: '—' },
  { value: 'Belum menikah', label: 'Belum menikah' },
  { value: 'Menikah', label: 'Menikah' },
  { value: 'Cerai', label: 'Cerai' },
];

const profileComplete = (patient: Patient): boolean =>
  (patient.nik ?? '').replace(/\D/g, '').length === 16 &&
  Boolean(patient.birthDate) &&
  Boolean(patient.address.trim());

const dateOf = (booking: Booking): string =>
  booking.date ?? '';

const visitsOf = (bookings: Booking[], rm: string): Booking[] =>
  bookings
    .filter((booking) => booking.rm === rm)
    .sort((a, b) => dateOf(b).localeCompare(dateOf(a)) || b.time.localeCompare(a.time));

interface StatProps {
  label: string;
  value: number;
  icon: ReactNode;
}

function Stat({ label, value, icon }: StatProps) {
  return (
    <div className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
      <div className="flex items-start justify-between gap-2">
        <p className="font-mono text-[22px] font-semibold leading-none tabular-nums text-ink">{value}</p>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-alt text-brand">
          {icon}
        </span>
      </div>
      <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
    </div>
  );
}

export default function PatientDataView() {
  const allPatients = useStore($patients);
  const patients = allPatients.filter((patient) => !patient.deletedAt);
  const archivedPatients = allPatients.filter((patient) => Boolean(patient.deletedAt));
  const bookings = useStore($bookings);
  const medicalRecords = useStore($medicalRecords);
  const { lang, t } = useI18n();
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Patient | null>(null);
  const [deepPatient, setDeepPatient] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<Patient | null>(null);
  const [historyLightbox, setHistoryLightbox] = useState<{
    photos: ClinicalPhotoItem[];
    index: number;
  } | null>(null);
  const [editTarget, setEditTarget] = useState<Patient | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    nik: '',
    birthPlace: '',
    birthDate: '',
    sex: '' as Patient['sex'],
    address: '',
    occupation: '',
    maritalStatus: '',
  });
  const [editError, setEditError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState('');
  const [addDuplicate, setAddDuplicate] = useState<Patient | null>(null);
  const [viewer, setViewer] = useState<{
    booking: Booking;
    visit: { date: string; diagnosis: string; note: string; code?: string };
    record?: MedicalRecord;
  } | null>(null);
  const [addForm, setAddForm] = useState({
    name: '',
    phone: '',
    nik: '',
    birthPlace: '',
    birthDate: '',
    sex: '' as Patient['sex'],
    address: '',
  });

  // Deep link `view-patient`: cari pasien lewat No. RM lalu buka detailnya.
  useEffect(() => {
    const handler = (event: Event) => {
      const intent = (event as CustomEvent<DeepLinkIntent>).detail;
      if (intent?.action === 'view-patient' && intent.params.patientId) {
        setDeepPatient(intent.params.patientId);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, handler);
    return () => window.removeEventListener(DEEP_LINK_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!deepPatient) return;
    const match = allPatients.find((patient) => patient.rm === deepPatient);
    if (!match) {
      if (allPatients.length > 0) {
        pushToast(t('deepLink.notFound'), 'error');
        setDeepPatient(null);
      }
      return;
    }
    setDeepPatient(null);
    setTab('active');
    setQuery(match.rm);
    setSelected(match);
  }, [deepPatient, allPatients, t]);

  const openEdit = (patient: Patient) => {
    setEditTarget(patient);
    setEditForm({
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
    setEditError('');
  };

  const saveEdit = () => {
    if (!editTarget) return;
    const name = editForm.name.trim();
    const phone = editForm.phone.replace(/\D/g, '');
    if (name.length < 3) {
      setEditError(t('patients.errName'));
      return;
    }
    if (phone.length < 9 || phone.length > 15) {
      setEditError(t('patients.errPhone'));
      return;
    }
    const phoneOwner = findPatientByPhone(editForm.phone);
    const nik = editForm.nik.replace(/\D/g, '');
    if (nik && nik.length !== 16) {
      setEditError(t('patients.errNik'));
      return;
    }
    const nikOwner = nik ? findPatientByNik(nik) : undefined;
    // Satu pasien = satu No. RM: NIK dan No. HP tidak boleh dipakai pasien lain.
    if (phoneOwner && phoneOwner.rm !== editTarget.rm) {
      setEditError(t('patients.errPhoneTaken', { name: phoneOwner.name, rm: phoneOwner.rm }));
      return;
    }
    if (nikOwner && nikOwner.rm !== editTarget.rm) {
      setEditError(t('patients.errNikTaken', { name: nikOwner.name, rm: nikOwner.rm }));
      return;
    }
    const saved = updatePatient(editTarget.rm, {
      name,
      phone,
      nik,
      birthPlace: editForm.birthPlace.trim(),
      birthDate: editForm.birthDate,
      sex: editForm.sex === 'L' || editForm.sex === 'P' ? editForm.sex : undefined,
      address: editForm.address.trim(),
      occupation: editForm.occupation.trim(),
      maritalStatus: editForm.maritalStatus.trim(),
    });
    if (!saved) {
      setEditError(t('patients.errUpdate'));
      return;
    }
    setSelected(saved);
    setEditTarget(null);
    pushToast(t('patients.updatedToast', { name: saved.name }));
  };

  const resetAdd = () => {
    setAddOpen(false);
    setAddError('');
    setAddDuplicate(null);
    setAddForm({ name: '', phone: '', nik: '', birthPlace: '', birthDate: '', sex: '', address: '' });
  };

  const saveNewPatient = () => {
    const name = addForm.name.trim();
    const phone = addForm.phone.replace(/\D/g, '');
    const nik = addForm.nik.replace(/\D/g, '');
    if (name.length < 3) {
      setAddError('Nama pasien minimal 3 karakter.');
      return;
    }
    if (phone.length < 9 || phone.length > 15) {
      setAddError('Nomor HP tidak valid.');
      return;
    }
    if (nik && nik.length !== 16) {
      setAddError('NIK harus 16 digit.');
      return;
    }
    const duplicate = findPatientByPhone(phone) ?? (nik ? findPatientByNik(nik) : undefined);
    if (duplicate) {
      setAddDuplicate(duplicate);
      setAddError(
        `No. HP atau NIK sudah terdaftar untuk ${duplicate.name} (${duplicate.rm}). Buka data pasien yang ada.`,
      );
      return;
    }
    setAddDuplicate(null);
    const created = addPatient({
      name,
      phone,
      nik,
      birthPlace: addForm.birthPlace.trim(),
      birthDate: addForm.birthDate,
      sex: addForm.sex === 'L' || addForm.sex === 'P' ? addForm.sex : undefined,
      address: addForm.address.trim(),
    });
    setSelected(created);
    pushToast(`Pasien ${created.name} ditambahkan dengan No. RM ${created.rm}.`);
    resetAdd();
  };

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    const sorted = [...patients].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    if (!q) return sorted;
    return sorted.filter(
      (patient) =>
        patient.name.toLowerCase().includes(q) ||
        patient.rm.toLowerCase().includes(q) ||
        (patient.memberNo ?? '').toLowerCase().includes(q) ||
        (patient.nik ?? '').includes(q) ||
        patient.phone.includes(q) ||
        patient.address.toLowerCase().includes(q),
    );
  }, [patients, q]);

  const savedRecords = Object.keys(medicalRecords).length;
  const patientPage = usePagination(results.length);
  const visiblePatients = results.slice(patientPage.start, patientPage.end);

  const linkMember = (patient: Patient) => {
    if (patient.memberNo) return;
    const updated = updatePatient(patient.rm, { member: true });
    if (!updated) return;
    setSelected(updated);
    pushToast(`Member ID ${updated.memberNo} tertaut ke ${updated.name} (${updated.rm}).`);
  };

  const openRecord = (patient: Patient, code?: string) => {
    const latest = code
      ? bookings.find((booking) => booking.code === code)
      : visitsOf(bookings, patient.rm)[0];
    if (latest) {
      setViewer({
        booking: latest,
        visit: {
          date: formatDateLong(dateOfBooking(latest), 'id'),
          diagnosis: medicalRecords[latest.code]?.primaryDiagnosis || latest.concern || '—',
          note: medicalRecords[latest.code]?.therapy || '',
          code: latest.code,
        },
        record: medicalRecords[latest.code],
      });
      return;
    }
    const date = patient.createdAt ? patient.createdAt.slice(0, 10) : '';
    const fallback: Booking = {
      code: patient.rm,
      rm: patient.rm,
      name: patient.name,
      phone: patient.phone,
      category: 'Kulit',
      time: '—',
      status: 'Completed',
      day: 'today',
      date,
      online: false,
    };
    setViewer({
      booking: fallback,
      visit: {
        date: date ? formatDateLong(date, 'id') : t('patients.noVisit'),
        diagnosis: t('patients.noRecord'),
        note: '',
      },
    });
  };

  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  // Front desk hanya mengelola identitas pasien, bukan isi rekam medis.
  const canViewRecords = me.role !== 'register';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 lg:gap-3">
        <Stat label={t('patients.kpiTotal')} value={patients.length} icon={<Users size={14} strokeWidth={1.7} />} />
        {canViewRecords && (
          <Stat label={t('patients.kpiRecords')} value={savedRecords} icon={<ClipboardList size={14} strokeWidth={1.7} />} />
        )}
        <Stat
          label={t('patients.kpiVisits')}
          value={bookings.length}
          icon={<CalendarDays size={14} strokeWidth={1.7} />}
        />
      </div>

      <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{t('patients.dbEyebrow')}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
              <IdCard size={14} strokeWidth={1.8} aria-hidden="true" /> {t('patients.title')}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted">
              {t('patients.countSummary', { results: results.length, total: patients.length })}
            </p>
          </div>
          <div className="flex w-full max-w-[560px] flex-wrap items-center gap-2 sm:justify-end">
            {me.role === 'superadmin' && (
              <div className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface p-0.5" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'active'}
                  onClick={() => setTab('active')}
                  className={`h-8 rounded-sm px-2.5 text-[11px] font-medium ${tab === 'active' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'}`}
                >
                  {t('common.activeTab')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'archive'}
                  onClick={() => setTab('archive')}
                  className={`inline-flex h-8 items-center gap-1 rounded-sm px-2.5 text-[11px] font-medium ${tab === 'archive' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'}`}
                >
                  <Archive size={11} strokeWidth={1.8} aria-hidden="true" /> {t('common.archiveTab')}
                </button>
              </div>
            )}
            <div className="relative flex-1">
            <Search
              size={15}
              strokeWidth={1.6}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                patientPage.setPage(1);
              }}
              placeholder={t('patients.searchPh')}
              aria-label={t('patients.searchAria')}
              className={inputClass}
            />
            </div>
            <RefreshButton />
            <button
              type="button"
              onClick={() => {
                setAddError('');
                setAddOpen(true);
              }}
              className="btn btn-primary btn-sm shrink-0"
            >
              <Plus size={13} strokeWidth={2} aria-hidden="true" />
              {t('patients.add')}
            </button>
          </div>
        </div>

        {tab === 'archive' ? (
          archivedPatients.length === 0 ? (
            <p className="px-4 py-12 text-center text-[12px] text-muted">{t('common.archiveEmpty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {archivedPatients.map((patient) => (
                <li key={patient.rm} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-ink">{patient.name}</p>
                    <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                      {patient.rm} · {patient.phone}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      restorePatient(patient.rm);
                      pushToast(t('patients.restored', { name: patient.name }));
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                  >
                    <RotateCcw size={11} strokeWidth={1.9} aria-hidden="true" /> {t('common.restore')}
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : results.length === 0 ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">
            {t('patients.emptySearch')}
          </p>
        ) : (
          <>
            <div className="scroll-slim hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th className="px-4 py-2.5 font-semibold">{t('patients.colRm')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('patients.colName')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('patients.colAgeSex')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('patients.colPhone')}</th>
                    <th className="px-4 py-2.5 font-semibold">Alamat</th>
                    <th className="px-4 py-2.5 text-right font-semibold">{t('patients.colAction')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visiblePatients.map((patient) => (
                    <tr
                      key={patient.rm}
                      className="border-b border-border transition-colors last:border-b-0 hover:bg-surface-alt"
                    >
                      <td className="px-4 py-2.5 font-mono text-[12px] tabular-nums text-ink">{patient.rm}</td>
                      <td className="px-4 py-2.5 text-[13px] text-ink">
                        <p>{patient.name}</p>
                        {patient.nik ? (
                          <p className="font-mono text-[10px] tabular-nums text-muted">
                            NIK {patient.nik}
                          </p>
                        ) : (
                          <span
                            className={`mt-0.5 inline-block rounded-sm px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.04em] ${
                              profileComplete(patient)
                                ? 'bg-ok-bg text-ok-ink'
                                : 'bg-warn-bg text-warn-ink'
                            }`}
                          >
                            {profileComplete(patient) ? t('patients.verified') : t('patients.incomplete')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[12px] text-muted">
                        {ageDetail(patient.birthDate, lang)} · {sexLabel(patient.sex)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[12px] tabular-nums text-muted">{patient.phone}</td>
                      <td className="max-w-[240px] truncate px-4 py-2.5 text-[12px] text-muted">
                        {patient.address || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          {canViewRecords && (
                            <button
                              type="button"
                              onClick={() => setHistoryFor(patient)}
                              className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              {t('patients.rmHistory')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelected(patient)}
                            className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                          >
                            {t('patients.detail')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {visiblePatients.map((patient) => (
                <li key={patient.rm} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-ink">{patient.name}</span>
                    <span className="font-mono text-[11px] tabular-nums text-muted">{patient.rm}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {ageDetail(patient.birthDate, lang)} · {sexLabel(patient.sex)} · {patient.phone}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted">
                    {patient.nik ? `NIK ${patient.nik}` : profileComplete(patient) ? t('patients.verified') : t('patients.incomplete')}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-muted">{patient.address || '—'}</p>
                  <div className="mt-2 flex gap-1.5">
                    {canViewRecords && (
                      <button
                        type="button"
                        onClick={() => setHistoryFor(patient)}
                        className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        {t('patients.rmHistory')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelected(patient)}
                      className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      {t('patients.detail')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {results.length > 0 && (
          <div className="border-t border-border">
            <TablePagination
              page={patientPage.page}
              pageCount={patientPage.pageCount}
              start={patientPage.start}
              end={patientPage.end}
              total={results.length}
              onPageChange={patientPage.setPage}
              noun="pasien"
            />
          </div>
        )}
      </section>

      <Drawer
        open={selected !== null}
        onClose={() => setSelected(null)}
        eyebrow={t('patients.title')}
        title={selected?.name ?? ''}
        widthClass="sm:w-[520px]"
        footer={
          selected ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openEdit(selected)}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <Pencil size={14} strokeWidth={1.8} aria-hidden="true" />
                {t('patients.editData')}
              </button>
              <button
                type="button"
                onClick={() => {
                  softDeletePatient(selected.rm);
                  pushToast(t('patients.deleted', { name: selected.name }));
                  setSelected(null);
                }}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-danger-ink hover:bg-danger-bg"
              >
                <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                {t('common.delete')}
              </button>
              {canViewRecords && (
                <button
                  type="button"
                  onClick={() => {
                    setHistoryFor(selected);
                    setSelected(null);
                  }}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                >
                  <ClipboardList size={15} strokeWidth={1.8} aria-hidden="true" />
                  {t('patients.recordsHistory')}
                </button>
              )}
            </div>
          ) : undefined
        }
      >
        {selected && (
          <div className="space-y-4">
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-sm bg-sand px-2 py-0.5 font-mono text-[11px] tabular-nums text-sand-ink">
                  {selected.rm}
                </span>
                {selected.memberNo && (
                  <span className="rounded-sm bg-surface-alt px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
                    Member {selected.memberNo}
                  </span>
                )}
                <span className="text-[11px] text-muted">
                  {ageDetail(selected.birthDate, lang)} · {sexLabel(selected.sex)}
                </span>
              </div>
              <dl className="mt-3 grid gap-2 text-[12px] sm:grid-cols-2">
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">Tempat, tanggal lahir</dt>
                  <dd className="mt-0.5 text-ink">
                    {selected.birthPlace || '—'},
                    {selected.birthDate ? ` ${formatDateLong(selected.birthDate, 'id')}` : ' tanggal lahir belum diisi'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">No. HP</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-ink">{selected.phone}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">NIK</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-ink">{selected.nik || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">Pekerjaan</dt>
                  <dd className="mt-0.5 text-ink">{selected.occupation || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">Status perkawinan</dt>
                  <dd className="mt-0.5 text-ink">{selected.maritalStatus || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{t('patients.colAddress')}</dt>
                  <dd className="mt-0.5 text-ink">{selected.address || '—'}</dd>
                </div>
              </dl>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    No. RM &amp; Member ID
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                    Satu pasien memiliki satu No. RM untuk rekam medis dan satu Member ID untuk
                    layanan estetika. Keduanya tertaut ke profil yang sama.
                  </p>
                </div>
                {!selected.memberNo && (
                  <button
                    type="button"
                    onClick={() => linkMember(selected)}
                    className="h-7 shrink-0 rounded-sm border border-brand bg-surface px-2.5 text-[11px] font-medium text-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                  >
                    {t('patients.linkMember')}
                  </button>
                )}
              </div>
              <dl className="mt-2.5 grid gap-2 text-[12px] sm:grid-cols-2">
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">No. RM</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-ink">{selected.rm}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">Member ID</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-ink">
                    {selected.memberNo || t('patients.notLinked')}
                  </dd>
                </div>
              </dl>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t('patients.summary')}
              </p>
              <p className="mt-2 rounded-sm border border-dashed border-border px-4 py-4 text-[11px] leading-relaxed text-muted">
                {t('patients.summaryBody')}
              </p>
            </div>
          </div>
        )}
      </Drawer>

      <Drawer
        open={editTarget !== null}
        onClose={() => {
          setEditTarget(null);
          setEditError('');
        }}
        eyebrow={t('patients.title')}
        title={editTarget ? `${t('patients.editTitle')} ${editTarget.name}` : t('patients.editTitle')}
        widthClass="sm:w-[500px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditTarget(null);
                setEditError('');
              }}
              className="inline-flex h-9 items-center rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              {t('patients.saveChanges')}
            </button>
          </div>
        }
      >
        {editTarget && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  No. RM
                </span>
                <input
                  value={editTarget.rm}
                  readOnly
                  className="h-9 w-full rounded-sm border border-border bg-surface-alt px-3 font-mono text-[12px] tabular-nums text-muted"
                />
              </label>
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.fullName')}
                </span>
                <input
                  value={editForm.name}
                  onChange={(event) => {
                    setEditForm({ ...editForm, name: event.target.value });
                    setEditError('');
                  }}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.colPhone')}
                </span>
                <input
                  value={editForm.phone}
                  onChange={(event) => {
                    setEditForm({ ...editForm, phone: event.target.value });
                    setEditError('');
                  }}
                  inputMode="tel"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  NIK
                </span>
                <input
                  value={editForm.nik}
                  onChange={(event) => {
                    setEditForm({ ...editForm, nik: event.target.value.replace(/\D/g, '').slice(0, 16) });
                    setEditError('');
                  }}
                  inputMode="numeric"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.birthPlace')}
                </span>
                <input
                  value={editForm.birthPlace}
                  onChange={(event) => setEditForm({ ...editForm, birthPlace: event.target.value })}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.birthDate')}
                </span>
                <DateField
                  value={editForm.birthDate || null}
                  onChange={(value) => setEditForm({ ...editForm, birthDate: value ?? '' })}
                  max={new Date().toISOString().slice(0, 10)}
                  ariaLabel={t('patients.birthDateAria')}
                />
              </label>
              <div>
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.sex')}
                </span>
                <Select
                  value={editForm.sex}
                  ariaLabel={t('patients.sex')}
                  size="xs"
                  options={SEX_OPTIONS}
                  onChange={(next) => setEditForm({ ...editForm, sex: next as Patient['sex'] })}
                />
              </div>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.occupation')}
                </span>
                <input
                  value={editForm.occupation}
                  onChange={(event) => setEditForm({ ...editForm, occupation: event.target.value })}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <div className="col-span-2">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.maritalStatus')}
                </span>
                <Select
                  value={editForm.maritalStatus}
                  ariaLabel={t('patients.maritalStatus')}
                  size="xs"
                  options={MARITAL_OPTIONS}
                  onChange={(next) => setEditForm({ ...editForm, maritalStatus: next })}
                />
              </div>
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('patients.colAddress')}
                </span>
                <textarea
                  value={editForm.address}
                  onChange={(event) => setEditForm({ ...editForm, address: event.target.value })}
                  rows={3}
                  className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-[12px] leading-relaxed text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
            </div>
            {editError && <p className="text-[11px] text-danger-ink">{editError}</p>}
            <p className="text-[10.5px] leading-relaxed text-muted">
              {t('patients.editNote')}
            </p>
          </div>
        )}
      </Drawer>

      {canViewRecords && (
      <Drawer
        open={historyFor !== null}
        onClose={() => setHistoryFor(null)}
        eyebrow={t('patients.historyEyebrow')}
        title={historyFor?.name ?? ''}
        widthClass="sm:w-[540px]"
      >
        {historyFor && (
          <div className="space-y-3">
            <p className="text-[11px] leading-relaxed text-muted">
              {t('patients.recordsList')} No. RM <span className="font-mono text-ink">{historyFor.rm}</span>.
              Dokumen bersifat read-only dan dibuka dengan pratinjau yang sama seperti halaman dokter.
            </p>
            {visitsOf(bookings, historyFor.rm).length === 0 ? (
              <p className="rounded-sm border border-dashed border-border px-4 py-8 text-center text-[12px] text-muted">
                {t('patients.noRecords')}
              </p>
            ) : (
              <ol className="space-y-2">
                {visitsOf(bookings, historyFor.rm).map((visit) => {
                  const record = medicalRecords[visit.code];
                  const diagnosis = record?.primaryDiagnosis || visit.concern || '—';
                  const visitPhotos = clinicalPhotoItems(record);
                  return (
                    <li key={visit.code} className="rounded-sm border border-border bg-surface p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] tabular-nums text-muted">
                            {visit.date ? formatDateLong(visit.date, 'id') : 'Tanggal tidak tercatat'} ·{' '}
                            {visit.time}
                          </p>
                          <p className="mt-0.5 text-[12px] font-medium text-ink">{diagnosis}</p>
                          {record?.chiefComplaint && (
                            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                              Keluhan: {record.chiefComplaint}
                            </p>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded-sm px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.05em] ${
                            record ? 'bg-ok-bg text-ok-ink' : 'bg-surface-alt text-muted'
                          }`}
                        >
                          {record ? 'Rekam medis' : visit.status}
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
                        onClick={() => openRecord(historyFor, visit.code)}
                        className="mt-2 inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                      >
                        <Eye size={11} strokeWidth={1.8} aria-hidden="true" /> {t('patients.viewRecord')}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </Drawer>
      )}

      {viewer && (
        <RecordDocumentModal
          open
          onClose={() => setViewer(null)}
          booking={viewer.booking}
          visit={viewer.visit}
          record={viewer.record}
        />
      )}

      <ClinicalPhotoLightbox
        photos={historyLightbox?.photos ?? []}
        initialIndex={historyLightbox?.index ?? 0}
        open={historyLightbox !== null}
        onClose={() => setHistoryLightbox(null)}
      />

      <Drawer
        open={addOpen}
        onClose={resetAdd}
        eyebrow="Data pasien"
        title={t('patients.add')}
        widthClass="sm:w-[500px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={resetAdd} className="btn btn-ghost btn-sm">
              {t('common.cancel')}
            </button>
            <button type="button" onClick={saveNewPatient} className="btn btn-primary btn-sm">
              <Plus size={13} strokeWidth={2} aria-hidden="true" /> {t('patients.savePatient')}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="rounded-sm border border-border bg-surface-alt px-3 py-2 text-[11px] leading-relaxed text-muted">
            {t('patients.addNote')}
          </p>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('patients.fullName')}
            </span>
            <input
              value={addForm.name}
              onChange={(event) => {
                setAddForm({ ...addForm, name: event.target.value });
                setAddError('');
              }}
              className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('patients.colPhone')}
              </span>
              <input
                value={addForm.phone}
                onChange={(event) => {
                  setAddForm({ ...addForm, phone: event.target.value });
                  setAddError('');
                }}
                inputMode="tel"
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                NIK
              </span>
              <input
                value={addForm.nik}
                onChange={(event) => {
                  setAddForm({ ...addForm, nik: event.target.value.replace(/\D/g, '').slice(0, 16) });
                  setAddError('');
                }}
                inputMode="numeric"
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Tempat lahir
              </span>
              <input
                value={addForm.birthPlace}
                onChange={(event) => setAddForm({ ...addForm, birthPlace: event.target.value })}
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Tanggal lahir
              </span>
              <DateField
                value={addForm.birthDate || null}
                onChange={(value) => setAddForm({ ...addForm, birthDate: value ?? '' })}
                max={new Date().toISOString().slice(0, 10)}
                ariaLabel={t('patients.birthDateNewAria')}
              />
            </label>
            <div>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Jenis kelamin
              </span>
              <Select
                value={addForm.sex}
                ariaLabel={t('patients.sexNewAria')}
                size="xs"
                options={SEX_OPTIONS}
                onChange={(next) => setAddForm({ ...addForm, sex: next as Patient['sex'] })}
              />
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('patients.colAddress')}
            </span>
            <textarea
              value={addForm.address}
              onChange={(event) => setAddForm({ ...addForm, address: event.target.value })}
              rows={3}
              className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-[12px] leading-relaxed text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>
          {addError && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-danger-ink">
              <p>{addError}</p>
              {addDuplicate && (
                <button
                  type="button"
                  onClick={() => {
                    const target = addDuplicate;
                    resetAdd();
                    setSelected(target);
                  }}
                  className="h-7 rounded-sm border border-brand bg-surface px-2 text-[11px] font-medium text-brand hover:bg-sand"
                >
                  {t('patients.openDuplicate', { rm: addDuplicate.rm })}
                </button>
              )}
            </div>
          )}
        </div>
      </Drawer>

      <ToastHost />
    </div>
  );
}
