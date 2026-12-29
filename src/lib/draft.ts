
export const DRAFT_PREFIX = 'dv_clinic:draft:';


export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface DraftEnvelope<T> {
  savedAt: number;
  data: T;
}

export const draftKey = (scope: {
  sessionId: string | null;
  bookingCode: string;
  rm?: string;
}): string =>
  `${DRAFT_PREFIX}rm:${scope.sessionId ?? 'anon'}:${scope.rm ?? 'tanpa-rm'}:${scope.bookingCode}`;

export const readDraft = <T>(key: string): DraftEnvelope<T> | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DraftEnvelope<T>> | null;
    if (!parsed || typeof parsed.savedAt !== 'number' || parsed.data === undefined) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (Date.now() - parsed.savedAt > DRAFT_TTL_MS) {
      window.localStorage.removeItem(key);
      return null;
    }
    return { savedAt: parsed.savedAt, data: parsed.data as T };
  } catch {
    return null;
  }
};


export const writeDraft = <T>(key: string, data: T): number | null => {
  const savedAt = Date.now();
  if (typeof window === 'undefined') return null;
  try {
    window.localStorage.setItem(key, JSON.stringify({ savedAt, data } satisfies DraftEnvelope<T>));
    return savedAt;
  } catch {
    
    return null;
  }
};

export const clearDraft = (key: string): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
  }
};


export const clearAllDrafts = (): void => {
  if (typeof window === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(DRAFT_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
  }
};


export const draftTimeLabel = (savedAt: number): string =>
  new Date(savedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
