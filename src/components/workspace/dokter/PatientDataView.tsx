import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '@nanostores/react';
import { CalendarDays, ClipboardList, IdCard, Search, Users } from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import RefreshButton from '../../ui/react/RefreshButton';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import VisitRecordModal from './VisitRecordModal';
import {
  $bookings,
  $medicalRecords,
  $patients,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { dateOfBooking, type Booking, type Patient, type PastVisit } from '../../../stores/seed';
import { ageDetail } from '../../../lib/format';
import { formatDateLong } from '../../../lib/date';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const sexLabel = (sex: Patient['sex']) =>
  sex === 'P' ? 'Perempuan' : sex === 'L' ? 'Laki-laki' : '—';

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
  const [recordView, setRecordView] = useState<{ booking: Booking; visit: PastVisit } | null>(null);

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
  const selectedVisits = selected ? visitsOf(bookings, selected.rm) : [];
  const patientPage = usePagination(results.length);
  const visiblePatients = results.slice(patientPage.start, patientPage.end);

  const openRecord = (patient: Patient) => {
    const latest = visitsOf(bookings, patient.rm)[0];
    if (latest) {
      setRecordView({
        booking: latest,
        visit: {
          date: formatDateLong(dateOfBooking(latest), 'id'),
          diagnosis: medicalRecords[latest.code]?.primaryDiagnosis || latest.concern || '—',
          note: medicalRecords[latest.code]?.therapy || '',
          code: latest.code,
        },
      });
      return;
    }
    const date = patient.createdAt ? patient.createdAt.slice(0, 10) : '';
    setRecordView({
      booking: {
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
      },
      visit: {
        date: date ? formatDateLong(date, 'id') : 'Belum ada kunjungan',
        diagnosis: 'Belum ada rekam medis',
        note: '',
      },
    });
  };

  const { mounted, me, allowed } = useWorkspaceAccess(['dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 lg:gap-3">
        <Stat label="Total pasien" value={patients.length} icon={<Users size={14} strokeWidth={1.7} />} />
        <Stat label="Rekam medis tersimpan" value={savedRecords} icon={<ClipboardList size={14} strokeWidth={1.7} />} />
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
          <div className="flex w-full max-w-[420px] items-center gap-2">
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
          </div>
        </div>

        {results.length > 0 && (
          <TablePagination
            page={patientPage.page}
            pageCount={patientPage.pageCount}
            start={patientPage.start}
            end={patientPage.end}
            total={results.length}
            onPageChange={patientPage.setPage}
            noun="pasien"
          />
        )}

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
                        {patient.name}
                        {patient.memberNo && (
                          <span className="ml-1.5 rounded-sm bg-sand px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-sand-ink">
                            {patient.memberNo}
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
                          <button
                            type="button"
                            onClick={() => openRecord(patient)}
                            className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                          >
                            Rekam medis
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelected(patient)}
                            className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                          >
                            Lihat data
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
                    {patient.memberNo ? ` · Member ${patient.memberNo}` : ''}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-muted">{patient.address || '—'}</p>
                  <div className="mt-2 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => openRecord(patient)}
                      className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      Rekam medis
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelected(patient)}
                      className="h-7 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      Lihat data
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <Drawer
        open={selected !== null}
        onClose={() => setSelected(null)}
        eyebrow="Data pasien"
        title={selected?.name ?? ''}
        widthClass="sm:w-[520px]"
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

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                Riwayat kunjungan &amp; rekam medis
              </p>
              {selectedVisits.length === 0 ? (
                <p className="mt-2 rounded-sm border border-dashed border-border px-4 py-6 text-center text-[12px] text-muted">
                  Belum ada kunjungan tercatat untuk pasien ini.
                </p>
              ) : (
                <ol className="mt-2 space-y-2">
                  {selectedVisits.map((visit) => {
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
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {recordView && (
        <VisitRecordModal
          open
          onClose={() => setRecordView(null)}
          booking={recordView.booking}
          visit={recordView.visit}
          record={medicalRecords[recordView.booking.code]}
        />
      )}
    </div>
  );
}
