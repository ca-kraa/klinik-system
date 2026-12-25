import { Check } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

const STEPS: TranslationKey[] = [
  'booking.step1',
  'booking.step2',
  'booking.step3',
  'booking.step4',
];

export default function BookingSteps({
  current,
  doctorOnly = false,
}: {
  current: 1 | 2 | 3 | 4;
  doctorOnly?: boolean;
}) {
  const { t } = useI18n();
  const steps = doctorOnly ? STEPS.slice(0, 1) : STEPS;

  return (
    <ol key={current} className="anim-fade-up flex items-center gap-1.5 sm:gap-2">
      {steps.map((key, index) => {
        const number = index + 1;
        const active = current === number;
        const done = current > number;
        return (
          <li key={key} className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border font-mono text-[11px] tabular-nums ${
                active
                  ? 'border-brand bg-brand text-white'
                  : done
                    ? 'border-brand bg-sand text-sand-ink'
                    : 'border-border bg-surface text-muted'
              }`}
            >
              {done ? <Check size={12} strokeWidth={2.2} aria-hidden="true" /> : number}
            </span>
            <span
              className={`min-w-0 text-[10px] font-medium uppercase leading-tight tracking-[0.08em] sm:text-[11px] ${active ? 'text-ink' : 'text-muted'}`}
            >
              {t(key)}
            </span>
            {index < steps.length - 1 && <span className="h-px flex-1 bg-border" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}
