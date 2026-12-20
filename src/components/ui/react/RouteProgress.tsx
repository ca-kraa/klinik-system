import { useEffect, useRef, useState } from 'react';

/**
 * Batang progres tipis di paling atas layar (gaya NProgress). Tampil saat
 * navigasi halaman (ClientRouter) dan saat aksi async memanggil startProgress().
 */
// Navigasi yang gagal/menggantung tidak selalu memicu astro:page-load; batas
// waktu ini memastikan batang progres tetap selesai di jalur gagal.
const NAVIGATION_FALLBACK_MS = 15_000;

export default function RouteProgress() {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const ticking = useRef<number | undefined>(undefined);
  const fallback = useRef<number | undefined>(undefined);
  const active = useRef(false);

  useEffect(() => {
    const tick = () => {
      setValue((current) => {
        if (current >= 92) return current;
        const remaining = 92 - current;
        return current + Math.max(0.6, remaining * 0.12);
      });
    };

    let finish = () => {};

    const start = () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(fallback.current);
      window.clearInterval(ticking.current);
      active.current = true;
      setValue((current) => (current > 0 && current < 90 ? current : 8));
      setVisible(true);
      ticking.current = window.setInterval(tick, 180);
      fallback.current = window.setTimeout(() => finish(), NAVIGATION_FALLBACK_MS);
    };

    finish = () => {
      window.clearTimeout(fallback.current);
      window.clearInterval(ticking.current);
      if (!active.current) {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setVisible(false), 200);
        return;
      }
      active.current = false;
      window.clearTimeout(timer.current);
      setValue(100);
      tick();
      timer.current = window.setTimeout(() => {
        setVisible(false);
        window.setTimeout(() => setValue(0), 220);
      }, 240);
    };

    const startEvent = () => {
      // Beberapa aksi async bisa tumpang tindih; event start hanya menandai aktif.
      if (active.current) return;
      start();
    };

    const beforePreparation = (event: Event) => {
      start();
      // Bila pengambilan halaman gagal/timeout, selesaikan batang progres.
      const loader = (event as CustomEvent<{ loader?: Promise<unknown> }>).detail?.loader;
      if (loader && typeof loader.then === 'function') {
        loader.then(
          () => {},
          () => finish(),
        );
      }
    };

    document.addEventListener('astro:before-preparation', beforePreparation);
    document.addEventListener('astro:after-swap', finish);
    document.addEventListener('astro:page-load', finish);
    window.addEventListener('dv:progress-start', startEvent);
    window.addEventListener('dv:progress-done', finish);
    window.addEventListener('dv:progress-force-done', finish);

    return () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(fallback.current);
      window.clearInterval(ticking.current);
      document.removeEventListener('astro:before-preparation', beforePreparation);
      document.removeEventListener('astro:after-swap', finish);
      document.removeEventListener('astro:page-load', finish);
      window.removeEventListener('dv:progress-start', startEvent);
      window.removeEventListener('dv:progress-done', finish);
      window.removeEventListener('dv:progress-force-done', finish);
    };
  }, []);

  return (
    <div
      className={`route-loading ${visible ? 'is-active' : ''}`}
      aria-hidden="true"
      data-route-progress
    >
      <span className="route-loading-bar" style={{ width: `${value}%` }} />
    </div>
  );
}
