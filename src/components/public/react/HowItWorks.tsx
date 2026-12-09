import { ArrowRight, CalendarCheck2, ClipboardPenLine, Ticket } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

const STEPS: { title: TranslationKey; body: TranslationKey; icon: typeof Ticket }[] = [
  { title: 'how.step1', body: 'how.step1Desc', icon: CalendarCheck2 },
  { title: 'how.step2', body: 'how.step2Desc', icon: ClipboardPenLine },
  { title: 'how.step3', body: 'how.step3Desc', icon: Ticket },
];

export default function HowItWorks() {
  const { t } = useI18n();

  return (
    <section data-reveal className="mx-auto w-full max-w-[1200px] px-5 pb-16 pt-8 sm:px-8">
      <div className="rounded-md border border-border bg-surface-alt p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t('how.eyebrow')}</p>
            <h2 className="mt-1 text-[19px] font-semibold text-ink">{t('how.title')}</h2>
          </div>
          <a
            href="/booking"
            className="tap inline-flex h-9 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3.5 text-[12px] font-medium text-white hover:bg-brand-hover"
          >
            {t('how.cta')}
            <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
          </a>
        </div>

        <ol className="mt-5 grid gap-2.5 sm:grid-cols-3">
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <li
                key={step.title}
                data-reveal
                className="hover-lift flex items-start gap-3 rounded-md border border-border bg-surface p-3.5"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
                  <Icon size={15} strokeWidth={1.7} />
                </span>
                <div>
                  <p className="font-mono text-[10px] tabular-nums text-muted">0{index + 1}</p>
                  <p className="text-[12px] font-semibold text-ink">{t(step.title)}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t(step.body)}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
