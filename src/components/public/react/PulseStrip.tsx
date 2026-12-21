import { useStore } from '@nanostores/react';
import { Clock, Users } from 'lucide-react';
import { $bookings, $slots, availableSlotsOn } from '../../../stores/clinic';
import { useI18n } from '../../../lib/i18n';
import { DATE_BY_DAY } from '../../../stores/seed';
import { useHydrated } from '../../../lib/useHydrated';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';

export default function PulseStrip() {
  const { t } = useI18n();
  const slots = useStore($slots);
  const bookings = useStore($bookings);
  const left = availableSlotsOn(slots, bookings, DATE_BY_DAY.today.iso).length;
  const hydrated = useHydrated();

  if (!hydrated) {
    // No `data-reveal` on PulseStrip: it sits directly under the hero and must
    // be visible at once. Gating it behind the reveal observer left an invisible
    // 44px band that still reserved space above the doctor card.
    return (
      <SkeletonScreen label={t('common.loading')}>
        <section className="mx-auto w-full max-w-[1200px] px-5 sm:px-8">
          <div className="flex flex-wrap gap-6 rounded-md border border-border bg-surface-alt px-4 py-3">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-4 w-36" />
          </div>
        </section>
      </SkeletonScreen>
    );
  }

  const pulses = [
    { key: 'pulse.wait', label: t('pulse.wait'), icon: Clock },
    { key: 'pulse.walkin', label: t('hero.slotsLeft', { count: left }), icon: Users },
  ];

  return (
    <section className="mx-auto w-full max-w-[1200px] px-5 sm:px-8">
      <div className="anim-fade-up flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-border bg-surface-alt px-4 py-3 font-mono text-[12px] tabular-nums text-muted">
        {pulses.map((pulse) => {
          const Icon = pulse.icon;
          return (
            <span key={pulse.key} className="flex items-center gap-2">
              <Icon size={13} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
              {pulse.label}
            </span>
          );
        })}
      </div>
    </section>
  );
}
