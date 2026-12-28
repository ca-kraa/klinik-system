import { useEffect, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import { History, Lock, Megaphone, RefreshCw, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import {
  $activeCall,
  $bookings,
  $calledCodes,
  $callHistory,
  $prescriptions,
} from '../../../stores/clinic';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import NetworkPing from '../../ui/react/NetworkPing';
import ToastHost from '../../ui/react/Toast';
import PasswordInput from '../../ui/react/PasswordInput';
import { CALL_POINTS, announceCall, announceCallMany, canSpeak } from '../../../lib/announce';
import { api } from '../../../lib/api';
import { maskName } from '../../../lib/format';
import { queueOf } from '../../../lib/queue';
import { CLINIC } from '../../../stores/seed';
import { $displayCode, DISPLAY_UNLOCK_KEY } from '../../../stores/settings';
import { $syncStatus } from '../../../lib/sync';
import { isDesktopApp } from '../../../lib/platform';
import { categoryKey, useI18n } from '../../../lib/i18n';

const pad = (value: number) => String(value).padStart(2, '0');

export default function PanggilanView() {
  const bookings = useStore($bookings);
  const prescriptions = useStore($prescriptions);
  const rawCall = useStore($activeCall);
  // Layar hanya menampilkan panggilan yang sudah divalidasi dokter. Permintaan
  // front desk (pending) dan penolakan tidak boleh muncul sebagai panggilan.
  const activeCall = rawCall && (rawCall.status ?? 'approved') === 'approved' ? rawCall : null;
  const callHistory = useStore($callHistory);
  const calledCodes = useStore($calledCodes);
  const displayCode = useStore($displayCode);
  const syncStatus = useStore($syncStatus);
  const { t } = useI18n();
  const historyRef = useRef<HTMLUListElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  const lastSpoken = useRef<number | null>(null);
  const firstEffect = useRef(true);

  const [checked, setChecked] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [entry, setEntry] = useState('');
  const [codeError, setCodeError] = useState('');

  useEffect(() => {
    // Jendela layar yang dibuka dari workspace aplikasi desktop sudah memakai
    // sesi staf di perangkat yang sama, jadi kode akses layar tidak diminta.
    const openedFromApp =
      new URLSearchParams(window.location.search).get('app') === '1' && isDesktopApp();
    try {
      setUnlocked(
        openedFromApp || window.sessionStorage.getItem(DISPLAY_UNLOCK_KEY) === '1',
      );
    } catch {
      setUnlocked(openedFromApp);
    }
    setChecked(true);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    historyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [callHistory.length]);

  useEffect(() => {
    if (!activeCall) {
      lastSpoken.current = null;
      firstEffect.current = false;
      return;
    }
    if (lastSpoken.current === activeCall.calledAt) return;
    if (firstEffect.current && Date.now() - activeCall.calledAt > 60_000) {
      firstEffect.current = false;
      lastSpoken.current = activeCall.calledAt;
      return;
    }
    firstEffect.current = false;
    lastSpoken.current = activeCall.calledAt;
    const codes = activeCall.codes?.length ? activeCall.codes : [activeCall.code];
    if (codes.length > 1) announceCallMany(activeCall.point, codes);
    else announceCall(activeCall.point, codes[0]);
  }, [activeCall]);

  const submitCode = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const remote = await api.unlockDisplay(entry.trim());
    if (remote === 'unconfigured') {
      setCodeError('Kode akses layar belum diatur. Minta Super Admin mengaturnya di menu Pengaturan.');
      setEntry('');
      return;
    }
    if (remote === 'invalid') {
      setCodeError('Kode akses salah. Periksa kembali atau tanyakan ke admin praktik.');
      setEntry('');
      return;
    }
    if (remote === null && entry.trim() !== displayCode) {
      setCodeError('Kode akses salah. Periksa kembali atau tanyakan ke admin praktik.');
      setEntry('');
      return;
    }
    try {
      window.sessionStorage.setItem(DISPLAY_UNLOCK_KEY, '1');
    } catch {
    }
    setCodeError('');
    setEntry('');
    if (remote === 'ok') {
      window.location.reload();
      return;
    }
    setUnlocked(true);
  };

  if (!checked) {
    return (
      <SkeletonScreen label="Memeriksa kode akses layar…">
        <div className="flex min-h-screen items-center justify-center p-4">
          <div className="w-full max-w-[360px] rounded-md border border-border bg-surface p-6 shadow-hairline">
            <Skeleton className="h-9 w-9" />
            <Skeleton className="mt-4 h-4 w-40" />
            <Skeleton className="mt-3 h-10 w-full" />
            <Skeleton className="mt-3 h-10 w-full" />
          </div>
        </div>
      </SkeletonScreen>
    );
  }

  if (!unlocked) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <form
          onSubmit={submitCode}
          className="anim-fade-up w-full max-w-[380px] rounded-md border border-border bg-surface p-6 shadow-hairline"
        >
          <span
            className="flex h-10 w-10 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <Lock size={18} strokeWidth={1.7} />
          </span>
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            {CLINIC.name}
          </p>
          <h1 className="mt-0.5 text-[22px] font-semibold leading-tight text-ink">Layar Panggilan</h1>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">
            Masukkan kode akses layar untuk membuka daftar panggilan. Kode dapat diubah staf di
            menu Pengaturan.
          </p>

          <span className="mt-4 block text-[13px] font-medium text-ink">
            Kode akses
          </span>
          <div className="mt-1.5">
            <PasswordInput
              id="display-code"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={entry}
              onChange={(value) => {
                setEntry(value);
                setCodeError('');
              }}
              placeholder="••••••"
              ariaLabel="Kode akses"
              className="h-11 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[16px] tabular-nums tracking-[0.3em] text-ink focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </div>

          {codeError && (
            <p className="mt-2 rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
              {codeError}
            </p>
          )}

          <button
            type="submit"
            className="tap mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Lock size={14} strokeWidth={1.8} aria-hidden="true" />
            Buka layar
          </button>
        </form>
      </div>
    );
  }

  const waiting = queueOf(bookings, 'today').filter(
    (booking) =>
      booking.status === 'Checked-In' &&
      booking.category !== 'Resep' &&
      !calledCodes.includes(booking.code),
  );
  const readyPrescriptions = prescriptions.filter(
    (rx) => rx.status === 'Ready for Pickup' && !calledCodes.includes(rx.code),
  );
  const rxBookings = queueOf(bookings, 'today').filter(
    (booking) =>
      booking.category === 'Resep' &&
      booking.status !== 'Completed' &&
      !calledCodes.includes(booking.code),
  );
  const pharmacyTotal = readyPrescriptions.length + rxBookings.length;
  const speechAvailable = canSpeak();

  const statusOf = (code: string): { label: string; tone: string } => {
    const codes = activeCall?.codes?.length ? activeCall.codes : activeCall ? [activeCall.code] : [];
    return codes.includes(code)
      ? { label: 'Sedang dipanggil', tone: 'text-ok-ink' }
      : { label: 'Siap dipanggil', tone: 'text-muted' };
  };

  const historyShown = callHistory.slice(0, 5);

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
          <p
            aria-live="polite"
            title="Status sinkronisasi layar dengan server"
            className={`mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium ${
              syncStatus === 'online'
                ? 'text-ok-ink'
                : syncStatus === 'reconnecting'
                  ? 'text-warn-ink'
                  : 'text-danger-ink'
            }`}
          >
            {syncStatus === 'online' ? (
              <Wifi size={12} strokeWidth={1.9} aria-hidden="true" />
            ) : syncStatus === 'reconnecting' ? (
              <RefreshCw size={12} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <WifiOff size={12} strokeWidth={1.9} aria-hidden="true" />
            )}
            {syncStatus === 'online'
              ? t('common.connected')
              : syncStatus === 'reconnecting'
                ? t('common.reconnecting')
                : t('common.disconnected')}
          </p>
          <div className="mt-1.5">
            <NetworkPing size="md" />
          </div>
        </div>
      </header>

      <div className="grid flex-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="anim-fade-up flex flex-col justify-center rounded-md border border-border bg-surface p-6 shadow-hairline sm:p-10">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Sedang dipanggil</p>

          {activeCall ? (
            <div className="pt-6">
              {activeCall.codes && activeCall.codes.length > 1 ? (
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {activeCall.codes.map((code) => (
                    <p
                      key={code}
                      className="font-mono text-[40px] font-semibold leading-none tabular-nums tracking-[-0.03em] text-ink sm:text-[56px]"
                    >
                      {code}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="break-words font-mono text-[64px] font-semibold leading-none tabular-nums tracking-[-0.03em] text-ink sm:text-[110px]">
                  {activeCall.code}
                </p>
              )}
              {activeCall.codes && activeCall.codes.length > 1 ? (
                <div className="mt-4">
                  <p className="text-[18px] font-semibold text-ink sm:text-[22px]">
                    {activeCall.codes.length} pasien dipanggil sekaligus
                  </p>
                  <ul className="mt-2 max-w-[520px] divide-y divide-border rounded-sm border border-border">
                    {(activeCall.patients ?? activeCall.codes.map((code) => ({ code, name: '' }))).map(
                      (patient) => (
                        <li
                          key={patient.code}
                          className="flex items-baseline justify-between gap-3 px-3 py-1.5"
                        >
                          <span className="font-mono text-[15px] font-semibold tabular-nums text-ink">
                            {patient.code}
                          </span>
                          <span className="truncate text-[13px] text-muted">
                            {patient.name ? maskName(patient.name) : '—'}
                          </span>
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              ) : (
                <p className="mt-4 text-[22px] font-semibold text-ink sm:text-[28px]">
                  {maskName(activeCall.name)}
                </p>
              )}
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
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-muted">{t(categoryKey(booking.category))}</p>
                        <p className={`text-[11px] font-medium ${statusOf(booking.code).tone}`}>
                          {statusOf(booking.code).label}
                        </p>
                      </div>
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
                  {pharmacyTotal}
                </span>
              </div>
              {pharmacyTotal === 0 ? (
                <p className="px-4 py-6 text-center text-[11px] text-muted">Belum ada resep siap diambil.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {rxBookings.map((booking) => (
                    <li key={booking.code} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-mono text-[14px] font-semibold tabular-nums text-ink">{booking.code}</p>
                        <p className="font-mono text-[12px] tabular-nums text-muted">{booking.time}</p>
                      </div>
                      <p className="mt-0.5 truncate text-[15px] text-ink">{maskName(booking.name)}</p>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-muted">
                          Tebus resep{booking.prescription?.doctorName ? ` · ${booking.prescription.doctorName}` : ''}
                        </p>
                        <p className="text-[11px] text-muted">Booking online</p>
                      </div>
                    </li>
                  ))}
                  {readyPrescriptions.map((rx) => (
                    <li key={rx.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-mono text-[14px] font-semibold tabular-nums text-ink">{rx.code}</p>
                        <p className="font-mono text-[12px] tabular-nums text-muted">{rx.arrival}</p>
                      </div>
                      <p className="mt-0.5 truncate text-[15px] text-ink">{maskName(rx.patient)}</p>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-muted">
                          {rx.id} · {rx.items.length} item
                          {rx.calledAt ? ` · dipanggil ${rx.calledAt}` : ''}
                        </p>
                        <p className="text-[11px] text-muted">
                          {rx.calledAt ? 'Dipanggil' : 'Siap dipanggil apoteker'}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-border">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-alt px-4 py-2">
                <div>
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                    <History size={12} strokeWidth={1.9} aria-hidden="true" /> Riwayat panggilan
                  </p>
                  <p className="text-[10px] text-muted">5 panggilan terbaru</p>
                </div>
                <span className="rounded-sm border border-border bg-surface px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
                  {callHistory.length}
                </span>
              </div>
              {historyShown.length === 0 ? (
                <p className="px-4 py-6 text-center text-[11px] text-muted">
                  Belum ada panggilan pada sesi ini.
                </p>
              ) : (
                <>
                  <ul
                    ref={historyRef}
                    className="scroll-slim max-h-[220px] divide-y divide-border overflow-y-auto"
                  >
                    {historyShown.map((entry, index) => (
                      <li
                        key={`${entry.calledAt}-${entry.code}-${index}`}
                        className="flex items-center justify-between gap-3 px-4 py-2"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                            {entry.codes && entry.codes.length > 1
                              ? entry.codes.join(', ')
                              : entry.code}
                          </p>
                          <p className="truncate text-[11px] text-muted">
                            {maskName(entry.name)} ·{' '}
                            {entry.point === 'dokter' ? 'Ruang konsultasi' : 'Apotek'}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                          {entry.at}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {callHistory.length > 5 && (
                    <p className="border-t border-border px-4 py-1.5 text-[10px] text-muted">
                      Menampilkan 5 dari {callHistory.length} panggilan terbaru.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </section>
      </div>
      <ToastHost />
    </div>
  );
}
