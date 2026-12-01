import { LockKeyhole } from 'lucide-react';
import BookingStatusModal from './BookingStatusModal';
import LangSwitcher from '../../ui/react/LangSwitcher';
import { useI18n } from '../../../lib/i18n';
import { CLINIC } from '../../../stores/seed';

export default function SiteHeader() {
  const { t } = useI18n();

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg">
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8">
        <a href="/" className="flex items-center gap-2.5" aria-label={CLINIC.name}>
          <span className="h-5 w-5 bg-brand" aria-hidden="true" />
          <span className="text-[14px] font-semibold uppercase tracking-[0.16em] text-ink">{CLINIC.name}</span>
        </a>

        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-2 rounded-sm bg-ok-bg px-2.5 py-1 text-[11px] font-medium text-ok-ink lg:inline-flex">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            {t('header.open')}
          </span>
          <LangSwitcher />
          <a
            href="/staff-portal"
            title={t('header.staff')}
            className="tap hidden h-9 w-9 items-center justify-center rounded-sm border border-border bg-surface text-muted hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:inline-flex"
          >
            <LockKeyhole size={14} strokeWidth={1.7} aria-hidden="true" />
          </a>
          <BookingStatusModal />
        </div>
      </div>
    </header>
  );
}
