
import { isDesktopApp } from './platform';

export const isTauriRuntime = (): boolean =>
  isDesktopApp() ||
  (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window);

const tagToId = (tag: string): number => {
  let hash = 0;
  for (let index = 0; index < tag.length; index += 1) {
    hash = (hash * 31 + tag.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) || 1;
};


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
    
    return false;
  }
};
