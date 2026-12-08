import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import type { Store } from 'nanostores';
import { serverValueOf } from './store';

/** True after client hydration, so data-dependent UI can show a skeleton first. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}

/**
 * Membaca persistent atom tanpa memicu hydration mismatch: render pertama
 * memakai nilai awal (sama dengan HTML server), lalu nilai dari localStorage
 * dipakai setelah komponen ter-hidrasi.
 */
export function useHydratedStore<T>(store: Store<T>): T {
  const value = useStore(store);
  const hydrated = useHydrated();
  return hydrated ? value : serverValueOf(store);
}
