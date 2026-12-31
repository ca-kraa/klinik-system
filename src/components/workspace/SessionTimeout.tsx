import { useEffect, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import { TimerReset } from 'lucide-react';
import { $sessionId, logout, enforceDailySessionReset, isDailySessionExpired } from '../../stores/clinic';

const IDLE_MS = 2 * 60 * 60 * 1000;
const WARN_MS = 60 * 1000;
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'scroll', 'wheel', 'touchstart'] as const;

export default function SessionTimeout() {
  const sessionId = useStore($sessionId);
  const lastActivity = useRef(Date.now());
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    if (enforceDailySessionReset()) return;
    lastActivity.current = Date.now();

    const markActive = () => {
      lastActivity.current = Date.now();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') markActive();
    };

    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, markActive, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);

    const dailyTimer = window.setInterval(() => {
      if (isDailySessionExpired()) enforceDailySessionReset();
    }, 60_000);

    const timer = window.setInterval(() => {
      const left = IDLE_MS - (Date.now() - lastActivity.current);
      if (left <= 0) {
        window.clearInterval(timer);
        void logout().finally(() => {
          window.location.href = '/staff-portal';
        });
        return;
      }
      setSecondsLeft(left <= WARN_MS ? Math.ceil(left / 1000) : null);
    }, 1000);

    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, markActive));
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
      window.clearInterval(dailyTimer);
    };
  }, [sessionId]);

  if (!sessionId || secondsLeft === null) return null;

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div
      role="alert"
      className="anim-fade-up no-print fixed bottom-20 right-4 z-[75] w-[268px] max-w-[calc(100vw-2rem)] rounded-md border border-border bg-warn-bg p-3 shadow-hairline"
    >
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-warn-ink">
        <TimerReset size={12} strokeWidth={1.9} aria-hidden="true" />
        Sesi hampir berakhir
      </p>
      <p className="mt-1 font-mono text-[22px] font-semibold leading-none tabular-nums text-ink">
        {minutes}:{seconds}
      </p>
      <p className="mt-1 text-[11px] leading-relaxed text-muted">
        Tidak ada aktivitas selama 2 jam. Anda akan keluar otomatis.
      </p>
      <button
        type="button"
        onClick={() => {
          lastActivity.current = Date.now();
          setSecondsLeft(null);
        }}
        className="tap mt-2 h-8 w-full rounded-sm border border-brand bg-brand text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-warn-bg"
      >
        Tetap masuk
      </button>
    </div>
  );
}
