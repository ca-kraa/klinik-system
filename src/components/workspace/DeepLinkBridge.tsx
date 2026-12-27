import { useEffect } from 'react';
import {
  clearPendingIntent,
  intentHref,
  readPendingIntent,
} from '../../lib/deepLink';
import { pushToast } from '../ui/react/Toast';
import { translateNow } from '../../lib/i18n';
import { $sessionId } from '../../stores/clinic';

/**
 * Meneruskan aksi deep link ke halaman tujuan.
 *
 * Aplikasi desktop mengarahkan jendela ke `/workspace/...?dv_action=...`.
 * Script kecil di layout menyimpan intent itu sebelum React berjalan (halaman
 * bisa menulis ulang query-nya sendiri), lalu bridge ini memvalidasi dan
 * mengirim event `dermave:action` yang didengar view terkait.
 */
export default function DeepLinkBridge() {
  useEffect(() => {
    const run = () => {
      // Belum login: biarkan intent tersimpan. Guard workspace akan mengarahkan
      // ke halaman login, dan LoginCard melanjutkannya setelah masuk.
      if (!$sessionId.get()) return;
      const intent = readPendingIntent();
      if (!intent) return;
      if (intent.route !== window.location.pathname) {
        // Intent milik halaman lain (mis. sisa setelah login): lanjutkan di sana.
        clearPendingIntent();
        window.location.replace(intentHref(intent));
        return;
      }
      clearPendingIntent();
      if (!intent.action) {
        pushToast(translateNow('deepLink.invalid'), 'error');
        return;
      }
      window.dispatchEvent(
        new CustomEvent('dermave:action', {
          detail: { route: intent.route, action: intent.action, params: intent.params },
        }),
      );
    };
    run();
    // Astro ClientRouter mengganti halaman tanpa mount ulang layout.
    document.addEventListener('astro:page-load', run);
    return () => document.removeEventListener('astro:page-load', run);
  }, []);

  return null;
}
