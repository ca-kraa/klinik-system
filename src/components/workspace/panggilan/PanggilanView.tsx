import { useEffect, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Megaphone, Volume2, VolumeX } from 'lucide-react';
import { $activeCall, $bookings, $prescriptions } from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { CALL_POINTS, announceCall, canSpeak } from '../../../lib/announce';
import { maskName } from '../../../lib/format';
import { queueOf } from '../../../lib/queue';
import { CLINIC } from '../../../stores/seed';

const pad = (value: number) => String(value).padStart(2, '0');

export default function PanggilanView() {
  const bookings = useStore($bookings);
  const prescriptions = useStore($prescriptions);
  const activeCall = useStore($activeCall);
  const [now, setNow] = useState(() => new Date());
  const lastSpoken = useRef<number | null>(activeCall?.calledAt ?? null);
  const firstEffect = useRef(true);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Suara hanya keluar dari layar ini, baik saat tombol ditekan maupun saat tab lain
  // memperbarui panggilan lewat sinkronisasi localStorage.
  useEffect(() => {
    // Jangan ulangi panggilan lama saat halaman baru dibuka/di-refresh.
    if (firstEffect.current) {
      firstEffect.current = false;
      lastSpoken.current = activeCall?.calledAt ?? null;
      return;
    }
    if (!activeCall) {
      lastSpoken.current = null;
      return;
    }
    if (lastSpoken.current === activeCall.calledAt) return;
    lastSpoken.current = activeCall.calledAt;
    announceCall(activeCall.point, activeCall.code);
  }, [activeCall]);

  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'dokter', 'apoteker', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const waiting = queueOf(bookings, 'today').filter((booking) => booking.status === 'Checked-In');
  const readyPrescriptions = prescriptions.filter((rx) => rx.status === 'Ready for Pickup');
  const speechAvailable = canSpeak();

  // Jam dan waktu panggilan selalu WIB, bukan zona perangkat.
  const wibNow = new Date(now.getTime() + (420 + now.getTimezoneOffset()) * 60000);
  const clock = `${pad(wibNow.getHours())}:${pad(wibNow.getMinutes())}:${pad(wibNow.getSeconds())}`;
  const elapsed = activeCall ? Math.max(0, Math.floor((now.getTime() - activeCall.calledAt) / 1000)) : 0;
  const elapsedText = `${Math.floor(elapsed / 60)} menit ${pad(elapsed % 60)} detik lalu`;

  return (
    <div className="flex min-h-screen flex-col gap-4 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{CLINIC.name}</p>
          <h1 className="mt-0.5 text-[24px] font-semibold leading-tight text-ink sm:text-[32px]">Layar Panggilan</h1>
          <p className="mt-1 text-[12px] text-muted">Panggilan dokter dan apotek diputar dari layar ini.</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[40px] font-semibold leading-none tabular-nums tracking-[-0.02em] text-ink sm:text-[56px]">
            {clock}
          </p>
          <p
            className={`mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium ${
              speechAvailable ? 'text-ok-ink' : 'text-danger-ink'
            }`}
          >
            {speechAvailable ? (
              <Volume2 size={12} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <VolumeX size={12} strokeWidth={1.9} aria-hidden="true" />
            )}
            {speechAvailable ? 'Suara siap' : 'Browser tidak mendukung suara'}
          </p>
        </div>
      </header>

      <div className="grid flex-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="anim-fade-up flex flex-col justify-center rounded-md border border-border bg-surface p-6 shadow-hairline sm:p-10">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Sedang dipanggil</p>

          {activeCall ? (
            <div className="pt-6">
              <p className="break-words font-mono text-[64px] font-semibold leading-none tabular-nums tracking-[-0.03em] text-ink sm:text-[110px]">
                {activeCall.code}
              </p>
              <p className="mt-4 text-[22px] font-semibold text-ink sm:text-[28px]">{maskName(activeCall.name)}</p>
              <p className="mt-1 text-[13px] text-muted">Silakan menuju {CALL_POINTS[activeCall.point].id}</p>
              <p className="mt-4 font-mono text-[12px] tabular-nums text-muted">
                Dipanggil {activeCall.at} WIB · {elapsedText}
              </p>
            </div>
          ) : (
            <div className="py-16 text-center">
              <p className="font-mono text-[48px] font-semibold leading-none tabular-nums text-muted sm:text-[64px]">
                — — —
              </p>
              <p className="mt-4 text-[15px] font-medium text-ink">Belum ada panggilan.</p>
              <p className="mt-1 text-[12px] text-muted">Menunggu panggilan dari dokter atau apoteker.</p>
            </div>
          )}
        </section>

        <section className="anim-fade-up anim-delay-1 flex min-h-[320px] flex-col rounded-md border border-border bg-surface shadow-hairline">
          <div className="border-b border-border px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Antrean saat ini</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              <Megaphone size={14} strokeWidth={1.8} aria-hidden="true" /> Menunggu panggilan
            </p>
          </div>

          <div className="scroll-slim flex-1 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-alt px-4 py-2">
                <div>
                  <p className="text-[11px] font-semibold text-ink">Ruang konsultasi</p>
                  <p className="text-[10px] text-muted">Pasien check-in</p>
                </div>
                <span className="rounded-sm border border-border bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
                  {waiting.length}
                </span>
              </div>
              {waiting.length === 0 ? (
                <p className="px-4 py-6 text-center text-[11px] text-muted">Belum ada pasien check-in.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {waiting.map((booking) => (
                    <li key={booking.code} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-mono text-[14px] font-semibold tabular-nums text-ink">{booking.code}</p>
                        <p className="font-mono text-[12px] tabular-nums text-muted">{booking.time}</p>
                      </div>
                      <p className="mt-0.5 truncate text-[15px] text-ink">{maskName(booking.name)}</p>
                      <p className="mt-0.5 text-[11px] text-muted">{booking.category}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-border">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-alt px-4 py-2">
                <div>
                  <p className="text-[11px] font-semibold text-ink">Apotek</p>
                  <p className="text-[10px] text-muted">Resep siap diambil</p>
                </div>
                <span className="rounded-sm border border-border bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
                  {readyPrescriptions.length}
                </span>
              </div>
              {readyPrescriptions.length === 0 ? (
                <p className="px-4 py-6 text-center text-[11px] text-muted">Belum ada resep siap diambil.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {readyPrescriptions.map((rx) => (
                    <li key={rx.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-mono text-[14px] font-semibold tabular-nums text-ink">{rx.code}</p>
                        <p className="font-mono text-[12px] tabular-nums text-muted">{rx.arrival}</p>
                      </div>
                      <p className="mt-0.5 truncate text-[15px] text-ink">{maskName(rx.patient)}</p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {rx.id} · {rx.items.length} item
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
