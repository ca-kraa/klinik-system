import { ArrowRight, ShieldCheck, Sparkles, Stethoscope } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

interface ServiceGroup {
  key: string;
  title: TranslationKey;
  body: TranslationKey;
  icon: typeof Stethoscope;
  treatments: TranslationKey[];
}

const GROUPS: ServiceGroup[] = [
  {
    key: 'derma',
    title: 'services.dermaTitle',
    body: 'services.dermaBody',
    icon: Stethoscope,
    treatments: ['services.derma1', 'services.derma2', 'services.derma3'],
  },
  {
    key: 'venere',
    title: 'services.venereTitle',
    body: 'services.venereBody',
    icon: ShieldCheck,
    treatments: ['services.venere1', 'services.venere2', 'services.venere3'],
  },
  {
    key: 'aesthetic',
    title: 'services.aestheticTitle',
    body: 'services.aestheticBody',
    icon: Sparkles,
    treatments: ['services.aesthetic1', 'services.aesthetic2', 'services.aesthetic3'],
  },
];

export default function ServicesSection() {
  const { t } = useI18n();

  return (
    <section
      id="layanan"
      data-reveal
      className="mx-auto w-full max-w-[1200px] scroll-mt-24 px-5 pb-4 pt-10 sm:px-8"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            {t('services.eyebrow')}
          </p>
          <h2 className="mt-1.5 text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink sm:text-[26px]">
            {t('services.title')}
          </h2>
        </div>
        <p className="max-w-[460px] text-[12px] leading-relaxed text-muted">{t('services.lead')}</p>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {GROUPS.map((group, index) => {
          const Icon = group.icon;
          return (
            <article
              key={group.key}
              data-reveal
              style={{ animationDelay: `${index * 60}ms` }}
              className="hover-lift flex flex-col rounded-md border border-border bg-surface p-4 shadow-hairline"
            >
              <span
                className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink"
                aria-hidden="true"
              >
                <Icon size={16} strokeWidth={1.7} />
              </span>
              <h3 className="mt-3 text-[14px] font-semibold text-ink">{t(group.title)}</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">{t(group.body)}</p>

              <p className="mt-4 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t('services.popular')}
              </p>
              <ul className="mt-1.5 flex-1 space-y-1">
                {group.treatments.map((treatment) => (
                  <li
                    key={treatment}
                    className="flex items-center gap-1.5 text-[12px] text-ink"
                  >
                    <span className="h-1 w-1 rounded-full bg-brand" aria-hidden="true" />
                    {t(treatment)}
                  </li>
                ))}
              </ul>

              <a
                href="/booking"
                className="tap mt-4 inline-flex h-9 items-center justify-center gap-1.5 rounded-sm border border-brand bg-surface px-3 text-[12px] font-medium text-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                {t('services.cta')}
                <ArrowRight size={13} strokeWidth={1.9} aria-hidden="true" />
              </a>
            </article>
          );
        })}
      </div>
    </section>
  );
}
