import { useEffect, useState } from 'react';

/**
 * Indikator loading tipis di bawah navbar. Muncul saat Astro ClientRouter
 * menyiapkan halaman berikutnya dan meredup setelah halaman selesai diganti.
 */
export default function RouteProgress() {
  const [active, setActive] = useState(false);

  useEffect(() => {
    let hideTimer: number | undefined;

    const start = () => {
      window.clearTimeout(hideTimer);
      setActive(true);
      // Jaring pengaman bila event selesai tidak pernah datang.
      hideTimer = window.setTimeout(() => setActive(false), 10000);
    };

    const finish = () => {
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setActive(false), 220);
    };

    document.addEventListener('astro:before-preparation', start);
    document.addEventListener('astro:after-swap', finish);
    document.addEventListener('astro:page-load', finish);

    return () => {
      window.clearTimeout(hideTimer);
      document.removeEventListener('astro:before-preparation', start);
      document.removeEventListener('astro:after-swap', finish);
      document.removeEventListener('astro:page-load', finish);
    };
  }, []);

  return (
    <div
      className={`route-loading ${active ? 'is-active' : ''}`}
      aria-hidden="true"
      data-route-progress
    >
      <i />
      <i />
      <i />
    </div>
  );
}
