import { useEffect, useState } from 'react';

/** True after client hydration, so data-dependent UI can show a skeleton first. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}
