import { useEffect, useMemo, useState } from 'react';

export const PAGE_SIZE = 8;

export function usePagination(total: number, pageSize = PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount));
  }, [pageCount]);

  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * pageSize;
  const end = Math.min(start + pageSize, total);

  return { page: safePage, setPage, pageCount, start, end, pageSize };
}

export function useFilteredPage<T>(
  items: T[],
  matches: (item: T) => boolean,
  pageSize = PAGE_SIZE,
) {
  const filtered = useMemo(() => items.filter(matches), [items, matches]);
  return { filtered, ...usePagination(filtered.length, pageSize) };
}
