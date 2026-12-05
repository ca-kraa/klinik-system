import { RefreshCw } from 'lucide-react';

export default function RefreshButton({ label = 'Refresh' }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
    >
      <RefreshCw size={12} strokeWidth={1.9} aria-hidden="true" />
      {label}
    </button>
  );
}
