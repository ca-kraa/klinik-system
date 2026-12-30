import { apiFetch } from './api.ts';
import type { TherapistHistoryPage, TherapistHistoryQuery } from './therapistHistoryCore.ts';
export * from './therapistHistoryCore.ts';

export const fetchTherapistHistory = async (
  query: TherapistHistoryQuery,
): Promise<TherapistHistoryPage | null> => {
  try {
    const params = new URLSearchParams();
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.q) params.set('q', query.q);
    if (query.therapistId) params.set('therapistId', query.therapistId);
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('pageSize', String(query.pageSize));
    const response = await apiFetch(`/api/therapist-history?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as TherapistHistoryPage;
  } catch {
    return null;
  }
};
