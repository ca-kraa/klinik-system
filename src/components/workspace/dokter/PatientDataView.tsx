import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '@nanostores/react';
import { CalendarDays, ClipboardList, Eye, IdCard, Pencil, Plus, Search, Users } from 'lucide-react';
import DateField from '../../ui/react/DateField';
import Drawer from '../../ui/react/Drawer';
import RefreshButton from '../../ui/react/RefreshButton';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import { downloadMedicalRecordPdf, recordPdfFilename } from '../../../lib/medicalRecordPdf';
import type { MedicalRecord } from '../../../stores/clinic';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import {
  $bookings,
  $medicalRecords,
  $patients,
  addPatient,
  addPatientRmForPerson,
  findPatientByNik,
  findPatientByPhone,
  personIdOf,
  updatePatient,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { dateOfBooking, type Booking, type Patient } from '../../../stores/seed';
import { ageDetail } from '../../../lib/format';
import { formatDateLong } from '../../../lib/date';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const sexLabel = (sex: Patient['sex']) =>
  sex === 'P' ? 'Perempuan' : sex === 'L' ? 'Laki-laki' : '—';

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
  const patients = useStore($patients);
  const bookings = useStore($bookings);
  const medicalRecords = useStore($medicalRecords);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Patient | null>(null);
  const [historyFor, setHistoryFor] = useState<Patient | null>(null);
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
  const [addForm, setAddForm] = useState({
    name: '',
    phone: '',
    nik: '',
    birthPlace: '',
    birthDate: '',
    sex: '' as Patient['sex'],
    address: '',
  });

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
      setEditError('Nama pasien minimal 3 karakter.');
      return;
    }
    if (phone.length < 9 || phone.length > 15) {
      setEditError('Nomor HP tidak valid.');
      return;
    }
    const phoneOwner = findPatientByPhone(editForm.phone);
    const nik = editForm.nik.replace(/\D/g, '');
    if (nik && nik.length !== 16) {
      setEditError('NIK harus 16 digit.');
      return;
    }
    const nikOwner = nik ? findPatientByNik(nik) : undefined;
    // NIK + No. HP yang sama menandakan orang yang sama; beberapa No. RM boleh
    // berbagi identitas tersebut.
    const samePerson = Boolean(
      phoneOwner && nikOwner && personIdOf(phoneOwner) === personIdOf(nikOwner),
    );
    if (phoneOwner && phoneOwner.rm !== editTarget.rm && !samePerson) {
      setEditError('Nomor HP sudah dipakai pasien lain.');
      return;
    }
    if (nikOwner && nikOwner.rm !== editTarget.rm && !samePerson) {
      setEditError('NIK sudah dipakai pasien lain.');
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
      setEditError('Data pasien gagal diperbarui.');
      return;
    }
    setSelected(saved);
    setEditTarget(null);
    pushToast(`Data ${saved.name} diperbarui.`);
  };

  const resetAdd = () => {
    setAddOpen(false);
    setAddError('');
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
    if (findPatientByPhone(phone) || (nik && findPatientByNik(nik))) {
      setAddError('No. HP atau NIK sudah terdaftar. Buka data pasien yang ada.');
      return;
    }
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
  const linkedRecords = selected
    ? patients.filter((patient) => personIdOf(patient) === personIdOf(selected))
    : [];

  const createNewRm = (patient: Patient) => {
    const created = addPatientRmForPerson(patient);
    setSelected(created);
    pushToast(`No. RM ${created.rm} dibuat untuk ${patient.name}.`);
  };

  const showRecordPdf = async (
    booking: Booking,
    visit: { date: string; diagnosis: string; note: string; code?: string },
    record: MedicalRecord | undefined,
    filename: string,
    rm?: string,
  ) => {
    pushToast('Menyiapkan PDF rekam medis…', 'info');
    const result = await downloadMedicalRecordPdf(booking, visit, record, filename, {
      footer: rm ?? booking.rm ?? booking.code,
      footerNote: 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
    });
    pushToast(
      result === 'downloaded'
        ? 'PDF rekam medis diunduh.'
        : 'PDF rekam medis gagal dibuat. Coba lagi.',
      result === 'failed' ? 'error' : 'success',
    );
  };

  const openRecord = (patient: Patient, code?: string) => {
    const latest = code
      ? bookings.find((booking) => booking.code === code)
      : visitsOf(bookings, patient.rm)[0];
    if (latest) {
      const visit = {
        date: formatDateLong(dateOfBooking(latest), 'id'),
        diagnosis: medicalRecords[latest.code]?.primaryDiagnosis || latest.concern || '—',
        note: medicalRecords[latest.code]?.therapy || '',
        code: latest.code,
      };
      void showRecordPdf(
        latest,
        visit,
        medicalRecords[latest.code],
        recordPdfFilename(latest.rm ?? latest.code, latest.name),
        latest.rm,
      );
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
    void showRecordPdf(
      fallback,
      {
        date: date ? formatDateLong(date, 'id') : 'Belum ada kunjungan',
        diagnosis: 'Belum ada rekam medis',
        note: '',
      },
      undefined,
      recordPdfFilename(patient.rm, patient.name),
      patient.rm,
    );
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
        <Stat label="Total pasien" value={patients.length} icon={<Users size={14} strokeWidth={1.7} />} />
        {canViewRecords && (
          <Stat label="Rekam medis tersimpan" value={savedRecords} icon={<ClipboardList size={14} strokeWidth={1.7} />} />
        )}
        <Stat
          label="Total kunjungan"
          value={bookings.length}
          icon={<CalendarDays size={14} strokeWidth={1.7} />}
        />
      </div>

      <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Basis data klinik</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
              <IdCard size={14} strokeWidth={1.8} aria-hidden="true" /> Data Pasien
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted">
              {results.length} dari {patients.length} pasien
            </p>
          </div>
          <div className="flex w-full max-w-[560px] items-center gap-2">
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
              placeholder="Cari nama, No. RM, NIK, HP, atau alamat"
              aria-label="Cari pasien"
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
              Tambah Pasien
            </button>
          </div>
        </div>

        {results.length === 0 ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">
            Tidak ada pasien yang cocok dengan pencarian.
          </p>
        ) : (
          <>
            <div className="scroll-slim hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th className="px-4 py-2.5 font-semibold">No. RM</th>
                    <th className="px-4 py-2.5 font-semibold">Nama</th>
                    <th className="px-4 py-2.5 font-semibold">Umur / JK</th>
                    <th className="px-4 py-2.5 font-semibold">No. HP</th>
                    <th className="px-4 py-2.5 font-semibold">Alamat</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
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
                            {profileComplete(patient) ? 'Terverifikasi' : 'Belum Lengkap'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[12px] text-muted">
                        {ageDetail(patient.birthDate)} · {sexLabel(patient.sex)}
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
                              Riwayat RM
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelected(patient)}
                            className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                          >
                            Detail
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
                    {ageDetail(patient.birthDate)} · {sexLabel(patient.sex)} · {patient.phone}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted">
                    {patient.nik ? `NIK ${patient.nik}` : profileComplete(patient) ? 'Terverifikasi' : 'Belum Lengkap'}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-muted">{patient.address || '—'}</p>
                  <div className="mt-2 flex gap-1.5">
                    {canViewRecords && (
                      <button
                        type="button"
                        onClick={() => setHistoryFor(patient)}
                        className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        Riwayat RM
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelected(patient)}
                      className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      Detail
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
        eyebrow="Data pasien"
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
                Edit data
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
                  Riwayat Rekam Medis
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
                  {ageDetail(selected.birthDate)} · {sexLabel(selected.sex)}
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
                  <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">Alamat</dt>
                  <dd className="mt-0.5 text-ink">{selected.address || '—'}</dd>
                </div>
              </dl>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    Identitas orang (NIK + No. HP)
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                    Satu orang dapat memiliki beberapa No. RM / Member ID.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => createNewRm(selected)}
                  className="h-7 shrink-0 rounded-sm border border-brand bg-surface px-2.5 text-[11px] font-medium text-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  + No. RM baru
                </button>
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {linkedRecords.map((row) => {
                  const active = row.rm === selected.rm;
                  return (
                    <li key={row.rm}>
                      <button
                        type="button"
                        onClick={() => setSelected(row)}
                        aria-current={active ? 'true' : undefined}
                        className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 font-mono text-[11px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                          active
                            ? 'border-brand bg-sand text-sand-ink'
                            : 'border-border bg-bg text-ink hover:bg-surface-alt'
                        }`}
                      >
                        {row.rm}
                        {row.memberNo && (
                          <span className="font-sans text-[9px] uppercase tracking-[0.06em] text-muted">
                            {row.memberNo}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                Ringkasan pasien
              </p>
              <p className="mt-2 rounded-sm border border-dashed border-border px-4 py-4 text-[11px] leading-relaxed text-muted">
                Profil pasien ditampilkan terpisah dari riwayat medis. Buka “Riwayat Rekam Medis” untuk
                melihat daftar kunjungan dan dokumen rekam medis (read-only).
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
        eyebrow="Data pasien"
        title={editTarget ? `Edit ${editTarget.name}` : 'Edit data pasien'}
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
              Batal
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              Simpan Perubahan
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
                  Nama lengkap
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
                  No. HP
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
                  Tempat lahir
                </span>
                <input
                  value={editForm.birthPlace}
                  onChange={(event) => setEditForm({ ...editForm, birthPlace: event.target.value })}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Tanggal lahir
                </span>
                <DateField
                  value={editForm.birthDate || null}
                  onChange={(value) => setEditForm({ ...editForm, birthDate: value ?? '' })}
                  max={new Date().toISOString().slice(0, 10)}
                  ariaLabel="Tanggal lahir pasien"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Jenis kelamin
                </span>
                <select
                  value={editForm.sex}
                  onChange={(event) => setEditForm({ ...editForm, sex: event.target.value as Patient['sex'] })}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <option value="">—</option>
                  <option value="P">Perempuan</option>
                  <option value="L">Laki-laki</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Pekerjaan
                </span>
                <input
                  value={editForm.occupation}
                  onChange={(event) => setEditForm({ ...editForm, occupation: event.target.value })}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Status perkawinan
                </span>
                <select
                  value={editForm.maritalStatus}
                  onChange={(event) => setEditForm({ ...editForm, maritalStatus: event.target.value })}
                  className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <option value="">—</option>
                  <option value="Belum menikah">Belum menikah</option>
                  <option value="Menikah">Menikah</option>
                  <option value="Cerai">Cerai</option>
                </select>
              </label>
              <label className="col-span-2 block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Alamat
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
              Perubahan identitas dipakai untuk kunjungan berikutnya. Riwayat rekam medis tidak
              diubah.
            </p>
          </div>
        )}
      </Drawer>

      <Drawer
        open={historyFor !== null}
        onClose={() => setHistoryFor(null)}
        eyebrow="Riwayat pasien"
        title={historyFor?.name ?? ''}
        widthClass="sm:w-[540px]"
      >
        {historyFor && (
          <div className="space-y-3">
            <p className="text-[11px] leading-relaxed text-muted">
              Daftar rekam medis No. RM <span className="font-mono text-ink">{historyFor.rm}</span>.
              Dokumen bersifat read-only dan terbuka di tab baru.
            </p>
            {visitsOf(bookings, historyFor.rm).length === 0 ? (
              <p className="rounded-sm border border-dashed border-border px-4 py-8 text-center text-[12px] text-muted">
                Belum ada rekam medis untuk pasien ini.
              </p>
            ) : (
              <ol className="space-y-2">
                {visitsOf(bookings, historyFor.rm).map((visit) => {
                  const record = medicalRecords[visit.code];
                  const diagnosis = record?.primaryDiagnosis || visit.concern || '—';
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
                      {record && (
                        <button
                          type="button"
                          onClick={() => openRecord(historyFor, visit.code)}
                          className="mt-2 inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                        >
                          <Eye size={11} strokeWidth={1.8} aria-hidden="true" /> Lihat rekam medis
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </Drawer>

      <Drawer
        open={addOpen}
        onClose={resetAdd}
        eyebrow="Data pasien"
        title="Tambah pasien"
        widthClass="sm:w-[500px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={resetAdd} className="btn btn-ghost btn-sm">
              Batal
            </button>
            <button type="button" onClick={saveNewPatient} className="btn btn-primary btn-sm">
              <Plus size={13} strokeWidth={2} aria-hidden="true" /> Simpan Pasien
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="rounded-sm border border-border bg-surface-alt px-3 py-2 text-[11px] leading-relaxed text-muted">
            No. RM dibuat otomatis. No. HP dan NIK tidak boleh dipakai pasien lain.
          </p>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Nama lengkap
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
                No. HP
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
                ariaLabel="Tanggal lahir pasien baru"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Jenis kelamin
              </span>
              <select
                value={addForm.sex}
                onChange={(event) => setAddForm({ ...addForm, sex: event.target.value as Patient['sex'] })}
                className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              >
                <option value="">—</option>
                <option value="P">Perempuan</option>
                <option value="L">Laki-laki</option>
              </select>
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Alamat
            </span>
            <textarea
              value={addForm.address}
              onChange={(event) => setAddForm({ ...addForm, address: event.target.value })}
              rows={3}
              className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-[12px] leading-relaxed text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>
          {addError && <p className="text-[11px] text-danger-ink">{addError}</p>}
        </div>
      </Drawer>

      <ToastHost />
    </div>
  );
}
