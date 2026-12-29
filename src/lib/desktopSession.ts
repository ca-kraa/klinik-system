import { isDesktopApp, setDesktopSession } from './platform';

/**
 * Jembatan sesi desktop ke Rust.
 *
 * Token disimpan di Windows Credential Manager oleh Rust. Frontend hanya
 * menerimanya lewat IPC saat dibutuhkan, lalu menyimpannya di memori
 * (`platform.ts`). Dengan begitu token tidak ada di localStorage.
 */

interface DesktopSessionPayload {
  token?: string;
  deviceId?: string;
}

const invokeTauri = async <T>(command: string): Promise<T | null> => {
  if (!isDesktopApp()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return (await invoke(command)) as T;
  } catch {
    return null;
  }
};

/** Muat token + Device ID dari Rust ke memori. True bila sesi tersedia. */
export const loadDesktopSession = async (): Promise<boolean> => {
  const data = await invokeTauri<DesktopSessionPayload>('desktop_session');
  if (!data?.token || !data?.deviceId) {
    setDesktopSession(null);
    return false;
  }
  setDesktopSession({ token: data.token, device: data.deviceId });
  return true;
};

/** Hapus token dari Windows Credential Manager dan dari memori. */
export const clearDesktopStoredSession = async (): Promise<void> => {
  setDesktopSession(null);
  await invokeTauri<null>('desktop_sign_out');
};
