import { persistentAtom } from '@nanostores/persistent';
import type { WritableAtom } from 'nanostores';

/**
 * Nilai awal setiap persistent atom. Saat SSR (dan render pertama di klien)
 * nilai inilah yang tampil, karena localStorage baru boleh dibaca setelah
 * hidrasi selesai. Lihat `useHydratedStore`.
 */
const serverValues = new WeakMap<object, unknown>();

interface PersistentOptions<T> {
  encode?: (value: T) => string | undefined;
  decode?: (value: string) => T;
  listen?: boolean;
}

/**
 * `persistentAtom` yang mengingat nilai awalnya. Nilai awal dipakai sebagai
 * snapshot server agar HTML hasil prerender sama dengan render pertama klien.
 */
export function persistentStore<T>(
  key: string,
  initial: T,
  options?: PersistentOptions<T>,
): WritableAtom<T> {
  const store = persistentAtom<T>(key, initial, options as never);
  serverValues.set(store, initial);
  return store;
}

export function serverValueOf<T>(store: object): T {
  const initial = serverValues.get(store);
  return initial as T;
}
