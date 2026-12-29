import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { useI18n } from '../../../lib/i18n';
import {
  $connection,
  checkConnection,
  initConnectionMonitor,
} from '../../../lib/connection';


export default function OfflineIndicator() {
  const { t } = useI18n();
  const connection = useStore($connection);
  const [mounted, setMounted] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setMounted(true);
    initConnectionMonitor();
    
    
    void checkConnection();
  }, []);

  if (!mounted || connection !== 'offline') return null;

  const recheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await checkConnection({ force: true });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-clarity-mask="true"
      className="anim-rise fixed bottom-4 left-4 z-[60] inline-flex items-center gap-2 rounded-sm border border-danger-ink/30 bg-surface px-2.5 py-1.5 shadow-hairline"
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger-ink" aria-hidden="true" />
      <span className="text-[11px] font-medium text-danger-ink">{t('network.offline')}</span>
      <button
        type="button"
        onClick={() => void recheck()}
        disabled={checking}
        className="tap rounded-sm border border-border px-1.5 py-0.5 text-[10px] font-semibold text-ink transition-colors hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-60"
      >
        {checking ? t('network.checking') : t('network.checkConnection')}
      </button>
    </div>
  );
}
