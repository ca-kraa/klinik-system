import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import type { Store } from 'nanostores';
import { serverValueOf } from './store';


export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}


export function useHydratedStore<T>(store: Store<T>): T {
  const value = useStore(store);
  const hydrated = useHydrated();
  return hydrated ? value : serverValueOf(store);
}
