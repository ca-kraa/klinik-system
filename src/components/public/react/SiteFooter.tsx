import { useRef } from 'react';
import { Clock3, MapPin, MessageCircle } from 'lucide-react';
import { CLINIC } from '../../../stores/seed';
import { useI18n } from '../../../lib/i18n';

const TRIPLE_WINDOW = 900;

export default function SiteFooter() {
  const { t } = useI18n();
  const clicks = useRef<number[]>([]);

  const emblemClick = () => {
    const now = Date.now();
    clicks.current = clicks.current.filter((time) => now - time < TRIPLE_WINDOW);
    clicks.current.push(now);
    if (clicks.current.length >= 3) {
      clicks.current = [];
      window.location.href = '/staff-portal';
    }
  };

  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto w-full max-w-[1100px] px-5 pb-24 pt-12 sm:px-8 sm:pb-14">
        <div className="grid gap-8 sm:grid-cols-3">
          <div>
            <button
              type="button"
              onClick={emblemClick}
              aria-label="Klinik Aura"
              className="flex h-6 w-6 items-center justify-center bg-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            />
            <p className="mt-4 flex items-start gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <MapPin size={11} strokeWidth={1.8} className="mt-0.5 text-brand" aria-hidden="true" />
              {t('footer.location')}
            </p>
            <p className="mt-2 max-w-[240px] text-[13px] leading-relaxed text-muted">{CLINIC.address}</p>
          </div>

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <MessageCircle size={11} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              {t('footer.whatsapp')}
            </p>
            <p className="mt-2 font-mono text-[13px] tabular-nums text-ink">{CLINIC.whatsapp}</p>
            <p className="mt-1 text-[13px] text-muted">{t('footer.whatsappNote')}</p>
          </div>

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Clock3 size={11} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              {t('footer.hours')}
            </p>
            <p className="mt-2 font-mono text-[13px] tabular-nums text-ink">{t('footer.hoursValue')}</p>
            <p className="mt-1 text-[13px] text-muted">{t('footer.closedNote')}</p>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-[12px] text-muted">{t('footer.rights')}</p>
          <a
            href="/staff-portal"
            className="link-underline text-[11px] text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {t('footer.staffAccess')} →
          </a>
        </div>
      </div>
    </footer>
  );
}
