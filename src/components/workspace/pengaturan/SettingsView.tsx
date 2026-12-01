import { useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Clock3, RotateCcw, Save, Settings2, ShieldCheck } from 'lucide-react';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { SLOT_CAPACITY } from '../../../stores/clinic';
import {
  $settings,
  DEFAULT_SETTINGS,
  HOUR_OPTIONS,
  SLOT_MINUTE_OPTIONS,
  WEEKDAYS,
  minutesOf,
  openDaysLabel,
  saveSettings,
  timeSlotsOf,
  type ClinicSettings,
} from '../../../stores/settings';

const hourOptions = HOUR_OPTIONS.map((value) => ({ value, label: value }));
const minuteOptions = SLOT_MINUTE_OPTIONS.map((value) => ({ value: String(value), label: `${value} menit` }));

const sameSettings = (a: ClinicSettings, b: ClinicSettings): boolean =>
  a.openTime === b.openTime &&
  a.closeTime === b.closeTime &&
  a.slotMinutes === b.slotMinutes &&
  a.closedDays.length === b.closedDays.length &&
  [...a.closedDays].sort().every((day, index) => day === [...b.closedDays].sort()[index]);

export default function SettingsView() {
  const settings = useStore($settings);
  const { mounted, me, allowed } = useWorkspaceAccess(['dokter', 'superadmin']);

  const [draft, setDraft] = useState<ClinicSettings>(settings);
  const [error, setError] = useState('');

  const slots = useMemo(() => timeSlotsOf(draft), [draft]);
  const openMinutes = minutesOf(draft.openTime);
  const closeMinutes = minutesOf(draft.closeTime);
  const dirty = !sameSettings(draft, settings);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const update = (patch: Partial<ClinicSettings>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError('');
  };

  const toggleDay = (day: number) => {
    update({
      closedDays: draft.closedDays.includes(day)
        ? draft.closedDays.filter((value) => value !== day)
        : [...draft.closedDays, day],
    });
  };

  const submit = () => {
    if (closeMinutes <= openMinutes) {
      setError('Jam tutup harus lebih lambat dari jam buka.');
      return;
    }
    if (draft.closedDays.length === 7) {
      setError('Minimal satu hari harus buka agar pasien bisa memesan.');
      return;
    }
    saveSettings(draft);
    pushToast('Pengaturan jam praktik disimpan.');
  };

  const reset = () => {
    setDraft(DEFAULT_SETTINGS);
    setError('');
    pushToast('Form dikembalikan ke pengaturan awal.');
  };

  return (
    <div className="space-y-4">
      <div className="anim-fade-up flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <Settings2 size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              Jam &amp; Hari Buka
              <ShieldCheck size={13} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Perubahan langsung dipakai halaman publik, pemilihan jadwal, dan status buka klinik.
            </p>
          </div>
        </div>
        <span className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-muted">
          WIB (UTC+7)
        </span>
      </div>

      <section className="anim-fade-up anim-delay-1 grid gap-4 rounded-md border border-border bg-surface p-4 shadow-hairline sm:grid-cols-3">
        <div>
          <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <Clock3 size={12} strokeWidth={1.8} className="text-muted" aria-hidden="true" /> Jam buka
          </span>
          <Select
            value={draft.openTime}
            ariaLabel="Jam buka klinik"
            options={hourOptions}
            onChange={(value) => update({ openTime: value })}
          />
        </div>
        <div>
          <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <Clock3 size={12} strokeWidth={1.8} className="text-muted" aria-hidden="true" /> Jam tutup
          </span>
          <Select
            value={draft.closeTime}
            ariaLabel="Jam tutup klinik"
            options={hourOptions}
            onChange={(value) => update({ closeTime: value })}
          />
        </div>
        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Durasi per sesi</span>
          <Select
            value={String(draft.slotMinutes)}
            ariaLabel="Durasi per sesi"
            options={minuteOptions}
            onChange={(value) => update({ slotMinutes: Number(value) })}
          />
        </div>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Hari buka</p>
        <p className="mt-1 text-[12px] text-muted">
          Hari yang tidak dipilih dianggap tutup dan tidak muncul di kalender booking.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => {
            const closed = draft.closedDays.includes(day.value);
            return (
              <button
                key={day.value}
                type="button"
                aria-pressed={!closed}
                onClick={() => toggleDay(day.value)}
                className={`tap h-9 rounded-sm border px-3 text-[12px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
                  closed
                    ? 'border-border bg-surface text-muted hover:bg-sand'
                    : 'border-brand bg-brand text-white hover:bg-brand-hover'
                }`}
              >
                {day.id}
              </button>
            );
          })}
        </div>
        <p className="mt-2 font-mono text-[11px] tabular-nums text-muted">
          Buka: {openDaysLabel(draft, 'id')}
        </p>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            Pratinjau jam praktik
          </p>
          <span className="font-mono text-[11px] tabular-nums text-muted">
            {slots.length} sesi/hari · {slots.length * SLOT_CAPACITY} pasien/hari
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {slots.map((time) => (
            <span
              key={time}
              className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-ink"
            >
              {time}
            </span>
          ))}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          Kapasitas {SLOT_CAPACITY} pasien per jam. Jam yang sudah lewat otomatis dilewati pada hari
          berjalan.
        </p>
      </section>

      {error && (
        <p className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">{error}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={!dirty}
          className="tap inline-flex h-10 items-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Save size={14} strokeWidth={1.8} aria-hidden="true" />
          Simpan Pengaturan
        </button>
        <button
          type="button"
          onClick={reset}
          className="tap inline-flex h-10 items-center gap-1.5 rounded-sm border border-border bg-surface px-4 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
          Kembalikan default
        </button>
        {dirty && <span className="text-[11px] text-muted">Ada perubahan belum disimpan.</span>}
      </div>

      <ToastHost />
    </div>
  );
}
