import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import Drawer from '../../ui/react/Drawer';
import Segmented from '../../ui/react/Segmented';
import { pushToast } from '../../ui/react/Toast';
import { $selectedSlot, createBooking } from '../../../stores/clinic';
import { DAY_OPTIONS, DOCTOR, type Booking, type VisitCategory } from '../../../stores/seed';
import { formatTime } from '../../../lib/format';

const VISIT_OPTIONS = [
  { value: 'Kulit', label: 'Konsultasi Kulit' },
  { value: 'Kelamin', label: 'Konsultasi Kelamin / Privasi' },
  { value: 'Estetika', label: 'Tindakan Estetika' },
];

interface FormState {
  name: string;
  phone: string;
  dob: string;
  nik: string;
  category: VisitCategory;
  concern: string;
}

const BLANK: FormState = {
  name: '',
  phone: '',
  dob: '',
  nik: '',
  category: 'Kulit',
  concern: '',
};

type Errors = Partial<Record<keyof FormState, string>>;

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

function QrPlaceholder({ code }: { code: string }) {
  const size = 12;
  let hash = 7;
  for (let index = 0; index < code.length; index += 1) {
    hash = (hash * 31 + code.charCodeAt(index)) % 99991;
  }
  const cells: boolean[] = [];
  for (let index = 0; index < size * size; index += 1) {
    hash = (hash * 1103515245 + 12345) % 2147483648;
    cells.push(hash % 3 !== 0);
  }
  const isFinder = (x: number, y: number) => (x < 3 && y < 3) || (x > size - 4 && y < 3) || (x < 3 && y > size - 4);

  return (
    <div className="h-24 w-24 border border-border bg-surface p-1.5 text-ink" aria-hidden="true">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full">
        {Array.from({ length: size }).map((_, y) =>
          Array.from({ length: size }).map((__, x) => {
            const on = isFinder(x, y) ? !(x % 3 === 2 || y % 3 === 2) : cells[y * size + x];
            return on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="currentColor" /> : null;
          }),
        )}
      </svg>
    </div>
  );
}

export default function BookingDrawer() {
  const selected = useStore($selectedSlot);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(BLANK);
  const [errors, setErrors] = useState<Errors>({});
  const [created, setCreated] = useState<Booking | null>(null);

  const open = selected !== null;
  const dayMeta = selected ? DAY_OPTIONS.find((option) => option.key === selected.day) : undefined;

  useEffect(() => {
    if (!selected) {
      setStep(1);
      setCreated(null);
      setForm(BLANK);
      setErrors({});
    }
  }, [selected]);

  const close = () => $selectedSlot.set(null);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const validate = (): boolean => {
    const next: Errors = {};
    if (form.name.trim().length < 3) next.name = 'Nama lengkap minimal 3 karakter.';
    if (!/^[0-9+\s-]{9,18}$/.test(form.phone.trim())) next.phone = 'Nomor WhatsApp tidak valid.';
    if (!form.dob) next.dob = 'Tanggal lahir wajib diisi.';
    if (!/^\d{16}$/.test(form.nik.trim())) next.nik = 'NIK harus 16 digit angka.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const confirm = () => {
    if (!selected || !validate()) return;
    const booking = createBooking({
      ...form,
      day: selected.day,
      time: selected.time,
      online: true,
    });
    setCreated(booking);
    setStep(3);
    pushToast(`Booking ${booking.code} berhasil dibuat.`);
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      eyebrow="Booking Appointment"
      title={created ? `Tiket ${created.code}` : 'Reservasi kunjungan'}
      footer={
        step === 1 ? (
          <button
            type="button"
            onClick={() => setStep(2)}
            className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            Lanjut
          </button>
        ) : step === 2 ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-10 shrink-0 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              Kembali
            </button>
            <button
              type="button"
              onClick={confirm}
              className="h-10 flex-1 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              Konfirmasi Booking
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-10 flex-1 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              Unduh / Cetak Tiket
            </button>
            <button
              type="button"
              onClick={close}
              className="h-10 shrink-0 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              Selesai
            </button>
          </div>
        )
      }
    >
      <div className="mb-5 flex items-center gap-2">
        {['Ringkasan', 'Data', 'Tiket'].map((label, index) => {
          const number = index + 1;
          const active = step === number;
          const done = step > number;
          return (
            <div key={label} className="flex flex-1 items-center gap-2">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border font-mono text-[11px] tabular-nums ${
                  active
                    ? 'border-brand bg-brand text-white'
                    : done
                      ? 'border-brand bg-sand text-sand-ink'
                      : 'border-border bg-surface text-muted'
                }`}
              >
                {number}
              </span>
              <span className={`text-[11px] font-medium uppercase tracking-[0.08em] ${active ? 'text-ink' : 'text-muted'}`}>
                {label}
              </span>
              {index < 2 && <span className="h-px flex-1 bg-border" aria-hidden="true" />}
            </div>
          );
        })}
      </div>

      {step === 1 && selected && (
        <div className="anim-fade space-y-4">
          <div className="rounded-md border border-border bg-surface-alt p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Dokter</p>
            <p className="mt-1 text-[14px] font-medium text-ink">{DOCTOR.name}</p>
            <p className="text-[12px] text-muted">{DOCTOR.title}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Tanggal</dt>
                <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">{dayMeta?.date}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Waktu</dt>
                <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">{formatTime(selected.time)}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Ruang</dt>
                <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">{DOCTOR.room}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Durasi</dt>
                <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">30 menit</dd>
              </div>
            </dl>
          </div>
          <div className="rounded-md border border-border bg-ok-bg p-4">
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ok-ink">Privacy guarantee</p>
            <p className="mt-1 text-[12px] leading-relaxed text-ok-ink">
              Data Anda dilindungi. Kunjungan privasi tidak ditampilkan di layar antrean publik.
            </p>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="anim-fade space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Full Name</span>
            <input
              value={form.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder="Nama sesuai identitas"
              className={inputClass}
            />
            {errors.name && <span className="mt-1 block text-[11px] text-danger-ink">{errors.name}</span>}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">WhatsApp Number</span>
            <input
              value={form.phone}
              onChange={(event) => update('phone', event.target.value)}
              placeholder="0812xxxxxxx"
              inputMode="tel"
              className={`${inputClass} font-mono tabular-nums`}
            />
            {errors.phone && <span className="mt-1 block text-[11px] text-danger-ink">{errors.phone}</span>}
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">Date of Birth</span>
              <input
                type="date"
                value={form.dob}
                onChange={(event) => update('dob', event.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
              {errors.dob && <span className="mt-1 block text-[11px] text-danger-ink">{errors.dob}</span>}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">NIK</span>
              <input
                value={form.nik}
                onChange={(event) => update('nik', event.target.value.replace(/\D/g, '').slice(0, 16))}
                placeholder="16 digit"
                inputMode="numeric"
                className={`${inputClass} font-mono tabular-nums`}
              />
              {errors.nik && <span className="mt-1 block text-[11px] text-danger-ink">{errors.nik}</span>}
            </label>
          </div>

          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Visit Type</span>
            <Segmented
              ariaLabel="Visit type"
              value={form.category}
              onChange={(value) => update('category', value as VisitCategory)}
              options={VISIT_OPTIONS}
              className="w-full"
            />
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Keluhan (opsional)</span>
            <textarea
              rows={3}
              value={form.concern}
              onChange={(event) => update('concern', event.target.value)}
              placeholder="Deskripsi singkat keluhan Anda"
              className="w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </label>

          <p className="text-[11px] leading-relaxed text-muted">
            Data keluhan hanya dibaca oleh dokter yang menangani dan tidak ditampilkan pada antrean publik.
          </p>
        </div>
      )}

      {step === 3 && created && (
        <div className="anim-scale print-area rounded-md border border-border bg-surface p-5">
          <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Digital Queue Ticket</p>
              <p className="mt-1 font-mono text-[26px] font-semibold tabular-nums leading-none text-ink">{created.code}</p>
            </div>
            <span className="rounded-sm bg-ok-bg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-ok-ink">
              Confirmed
            </span>
          </div>

          <dl className="mt-4 space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">Tanggal</dt>
              <dd className="font-mono text-[12px] tabular-nums text-ink">{dayMeta?.date}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">Waktu</dt>
              <dd className="font-mono text-[12px] tabular-nums text-ink">{formatTime(created.time)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">Dokter</dt>
              <dd className="text-[12px] text-ink">{DOCTOR.name}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">Ruang</dt>
              <dd className="font-mono text-[12px] tabular-nums text-ink">{DOCTOR.room}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">Kunjungan</dt>
              <dd className="text-[12px] text-ink">{VISIT_OPTIONS.find((option) => option.value === created.category)?.label}</dd>
            </div>
          </dl>

          <div className="mt-4 flex items-center gap-4 border-t border-border pt-4">
            <QrPlaceholder code={created.code} />
            <p className="text-[11px] leading-relaxed text-muted">
              Datang 15 menit sebelum jadwal dan tunjukkan tiket ini di resepsionis. Bawa kartu identitas
              asli untuk verifikasi.
            </p>
          </div>
        </div>
      )}
    </Drawer>
  );
}
