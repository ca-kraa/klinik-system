import { useState } from 'react';
import { useStore } from '@nanostores/react';
import Modal from '../../ui/react/Modal';
import { $bookings } from '../../../stores/clinic';
import { DOCTOR } from '../../../stores/seed';
import { formatTime } from '../../../lib/format';
import { positionOf } from '../../../lib/queue';

export default function BookingStatusModal() {
  const bookings = useStore($bookings);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [foundCode, setFoundCode] = useState<string | null>(null);

  const booking = foundCode ? bookings.find((item) => item.code === foundCode) : undefined;
  const position = foundCode ? positionOf(bookings, foundCode) : 0;

  const lookup = () => {
    const clean = code.trim().toUpperCase();
    const match = bookings.find((item) => item.code.toUpperCase() === clean);
    if (!match) {
      setFoundCode(null);
      setError('Kode booking tidak ditemukan. Periksa kembali tiket Anda.');
      return;
    }
    setError('');
    setFoundCode(match.code);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 items-center justify-center rounded-sm border border-border bg-surface px-3 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      >
        Check Booking Status
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        eyebrow="Status Kunjungan"
        title="Check Booking Status"
        widthClass="max-w-[440px]"
      >
        <div className="space-y-4">
          <p className="text-[13px] leading-relaxed text-muted">
            Masukkan kode antrean dari tiket digital Anda. Data kunjungan privasi hanya menampilkan
            posisi antrean tanpa detail keluhan.
          </p>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Queue Code</span>
            <div className="flex gap-2">
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') lookup();
                }}
                placeholder="DV-003"
                className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
              <button
                type="button"
                onClick={lookup}
                className="h-10 shrink-0 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                Cek
              </button>
            </div>
          </label>

          {error && <p className="text-[12px] text-danger-ink">{error}</p>}

          {booking && (
            <div className="rounded-md border border-border bg-surface-alt p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[13px] tabular-nums text-ink">{booking.code}</span>
                <span className="rounded-sm bg-surface px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
                  {booking.status}
                </span>
              </div>
              <p className="mt-2 text-[14px] font-medium text-ink">{booking.name}</p>
              <dl className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Posisi antrean</dt>
                  <dd className="mt-0.5 font-mono text-[15px] tabular-nums text-ink">
                    {position > 0 ? `${position} / ${bookings.filter((item) => item.status !== 'Completed').length}` : 'Selesai'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Ruang</dt>
                  <dd className="mt-0.5 font-mono text-[15px] tabular-nums text-ink">{DOCTOR.room}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Jadwal</dt>
                  <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">{formatTime(booking.time)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Dokter</dt>
                  <dd className="mt-0.5 text-[13px] text-ink">{DOCTOR.name}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
