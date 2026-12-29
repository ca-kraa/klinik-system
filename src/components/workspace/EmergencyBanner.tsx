import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ExternalLink } from 'lucide-react';
import { isWebEmergency, openDeepLink } from '../../lib/platform';
import { useI18n } from '../../lib/i18n';
import { $sessionId, $staff } from '../../stores/clinic';


export default function EmergencyBanner() {
  const { t } = useI18n();
  const sessionId = useStore($sessionId);
  const staff = useStore($staff);
  const me = staff.find((row) => row.id === sessionId);
  const [web, setWeb] = useState(false);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    setWeb(isWebEmergency());
  }, []);

  // Terapis bekerja di browser mobile: jangan tampilkan banner darurat.
  if (me?.role === 'terapis') return null;
  if (!web) return null;

  const handleOpen = () => {
    openDeepLink();
    setFallback(true);
  };

  return (
    <div
      role="status"
      className="anim-fade mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn-ink/20 bg-warn-bg px-3 py-2 text-[12px] text-warn-ink"
    >
      <div className="min-w-0">
        <span className="font-medium">{t('web.emergencyBanner')}</span>
        <span className="ml-2 text-[11px] opacity-80">{t('web.emergencyHint')}</span>
        {fallback && (
          <p className="mt-1 text-[11px] font-medium">{t('web.deepLinkFallback')}</p>
        )}
      </div>
      <button
        type="button"
        onClick={handleOpen}
        className="tap inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-warn-ink/30 bg-surface px-2.5 text-[11px] font-semibold text-warn-ink transition-colors hover:bg-surface-alt"
      >
        <ExternalLink size={13} strokeWidth={1.7} aria-hidden="true" />
        {t('web.openInApp')}
      </button>
    </div>
  );
}
