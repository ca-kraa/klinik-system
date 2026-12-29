import { isDesktopApp, setDesktopDeviceId, setDesktopSession } from './platform';



interface DesktopSessionPayload {
  token?: string;
  deviceId?: string;
}

const invokeTauri = async <T>(command: string, args?: Record<string, unknown>): Promise<T | null> => {
  if (!isDesktopApp()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return (await invoke(command, args)) as T;
  } catch {
    return null;
  }
};


export const loadDesktopDevice = async (): Promise<string | null> => {
  const data = await invokeTauri<{ deviceId?: string }>('desktop_device_id');
  const device = data?.deviceId ?? null;
  if (device) setDesktopDeviceId(device);
  return device;
};


export const loadDesktopSession = async (): Promise<boolean> => {
  const data = await invokeTauri<DesktopSessionPayload>('desktop_session');
  if (!data?.token || !data?.deviceId) {
    setDesktopSession(null);
    return false;
  }
  setDesktopDeviceId(data.deviceId);
  setDesktopSession({ token: data.token, device: data.deviceId });
  return true;
};


export const storeDesktopStoredSession = async (token: string): Promise<boolean> => {
  const data = await invokeTauri<DesktopSessionPayload>('desktop_store_session', { token });
  if (!data?.token || !data?.deviceId) return false;
  setDesktopDeviceId(data.deviceId);
  setDesktopSession({ token: data.token, device: data.deviceId });
  return true;
};


export const clearDesktopStoredSession = async (): Promise<void> => {
  setDesktopSession(null);
  await invokeTauri<null>('desktop_sign_out');
};


export const clearDesktopWebviewCookies = async (): Promise<void> => {
  await invokeTauri<null>('desktop_clear_cookies');
};
