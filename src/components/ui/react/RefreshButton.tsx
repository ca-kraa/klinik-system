import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { refreshFromServer } from '../../../lib/sync';
import { checkConnection } from '../../../lib/connection';
import { useI18n } from '../../../lib/i18n';
import { doneProgress, startProgress } from '../../../lib/progress';

interface RefreshButtonProps {
  label?: string;
  onRefresh?: () => Promise<boolean | void> | boolean | void;
}

export default function RefreshButton({ label, onRefresh }: RefreshButtonProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    startProgress();
    // Aksi pengguna: boleh memicu satu cek koneksi on-demand (tanpa polling).
    void checkConnection({ force: true });
    try {
      if (onRefresh) {
        await onRefresh();
      } else {
        await refreshFromServer();
      }
    } finally {
      doneProgress();
      window.setTimeout(() => setBusy(false), 250);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={busy}
      aria-busy={busy}
      className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-wait disabled:opacity-60"
    >
      <RefreshCw
        size={12}
        strokeWidth={1.9}
        aria-hidden="true"
        className={busy ? 'animate-spin' : undefined}
      />
      {busy ? t('common.loading') : (label ?? t('common.refresh'))}
    </button>
  );
}
