/**
 * Notifikasi sistem untuk dua runtime:
 * - Aplikasi desktop Tauri (Windows): plugin notifikasi native. WebView2 tidak
 *   mendukung izin `Notification` browser, jadi modal izin browser dilewati.
 * - Web: Web Notification API seperti sebelumnya.
 */

/** Deteksi runtime Tauri sesuai konvensi Tauri v2. */
export const isTauriRuntime = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const tagToId = (tag: string): number => {
  let hash = 0;
  for (let index = 0; index < tag.length; index += 1) {
    hash = (hash * 31 + tag.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) || 1;
};

/** Minta izin notifikasi native Tauri (desktop) atau browser (web). */
export const ensureNotificationPermission = async (): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted, requestPermission } = await import(
        '@tauri-apps/plugin-notification'
      );
      if (await isPermissionGranted()) return true;
      return (await requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
};

/** Izin notifikasi saat ini tanpa memunculkan dialog. */
export const notificationPermissionGranted = async (): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted } = await import('@tauri-apps/plugin-notification');
      return await isPermissionGranted();
    } catch {
      return false;
    }
  }
  if (typeof Notification === 'undefined') return false;
  return Notification.permission === 'granted';
};

/** Tampilkan notifikasi sistem. Suara tetap ditangani pemanggil. */
export const showSystemNotification = async (
  title: string,
  body: string,
  tag: string,
): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted, requestPermission, sendNotification } = await import(
        '@tauri-apps/plugin-notification'
      );
      let granted = await isPermissionGranted();
      if (!granted) granted = (await requestPermission()) === 'granted';
      if (!granted) return false;
      sendNotification({
        id: tagToId(tag),
        title,
        body: body.slice(0, 200),
        autoCancel: true,
      });
      return true;
    } catch {
      return false;
    }
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return false;
  }
  try {
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    // Beberapa browser mobile menolak konstruktor Notification.
    return false;
  }
};
