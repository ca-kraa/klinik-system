import { ChevronLeft, ChevronRight } from 'lucide-react';

interface TablePaginationProps {
  page: number;
  pageCount: number;
  start: number;
  end: number;
  total: number;
  onPageChange: (page: number) => void;
  noun?: string;
}

const buttonClass =
  'inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-40';

export default function TablePagination({
  page,
  pageCount,
  start,
  end,
  total,
  onPageChange,
  noun = 'data',
}: TablePaginationProps) {
  if (total === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5">
      <p className="font-mono text-[11px] tabular-nums text-muted">
        {start + 1}–{end} dari {total} {noun}
      </p>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Halaman sebelumnya"
          className={buttonClass}
        >
          <ChevronLeft size={12} strokeWidth={2} aria-hidden="true" />
          Sebelumnya
        </button>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {page}/{pageCount}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= pageCount}
          aria-label="Halaman berikutnya"
          className={buttonClass}
        >
          Berikutnya
          <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
