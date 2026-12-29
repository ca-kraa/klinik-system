import { persistentAtom } from '@nanostores/persistent';
import type { WritableAtom } from 'nanostores';


const serverValues = new WeakMap<object, unknown>();

interface PersistentOptions<T> {
  encode?: (value: T) => string | undefined;
  decode?: (value: string) => T;
  listen?: boolean;
}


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
