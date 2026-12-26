import { useEffect, useState } from 'react';
import { isWebEmergency } from '../../lib/platform';
import { useI18n } from '../../lib/i18n';

/** Peringatan mode darurat untuk akses lewat browser web (bukan aplikasi desktop). */
export default function EmergencyBanner() {
  const { t } = useI18n();
  const [web, setWeb] = useState(false);

  useEffect(() => {
    setWeb(isWebEmergency());
  }, []);

  if (!web) return null;

  return (
    <div
      role="status"
      className="anim-fade mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn-ink/20 bg-warn-bg px-3 py-2 text-[12px] text-warn-ink"
    >
      <span className="font-medium">{t('web.emergencyBanner')}</span>
      <span className="text-[11px] opacity-80">{t('web.emergencyHint')}</span>
    </div>
  );
}
