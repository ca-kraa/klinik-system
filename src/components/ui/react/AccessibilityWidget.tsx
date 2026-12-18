import { useEffect } from 'react';
import {
  isAccessibilityWidgetPage,
  removeAccessibilityWidget,
  syncAccessibilityWidget,
} from '../../../lib/accessibilityWidget';

interface SwapDetail {
  to?: { pathname?: string };
}

/**
 * Memuat widget aksesibilitas Sienna hanya di halaman publik pasien setelah
 * hidrasi. Saat navigasi SPA menuju halaman internal (login/workspace), widget
 * dan script-nya dilepas agar tidak terbawa ke area admin.
 */
export default function AccessibilityWidget() {
  useEffect(() => {
    const pathOf = () => window.location.pathname;
    const sync = () => syncAccessibilityWidget(pathOf());

    const onBeforeSwap = (event: Event) => {
      const to = (event as CustomEvent<SwapDetail>).detail?.to?.pathname;
      if (to && !isAccessibilityWidgetPage(to)) removeAccessibilityWidget();
    };
    const onPageLoad = () => sync();

    sync();
    document.addEventListener('astro:before-swap', onBeforeSwap);
    document.addEventListener('astro:page-load', onPageLoad);

    return () => {
      document.removeEventListener('astro:before-swap', onBeforeSwap);
      document.removeEventListener('astro:page-load', onPageLoad);
      // Jangan hapus widget saat pindah antar halaman publik; hanya saat
      // benar-benar meninggalkan halaman publik.
      if (!isAccessibilityWidgetPage(pathOf())) removeAccessibilityWidget();
    };
  }, []);

  return null;
}
