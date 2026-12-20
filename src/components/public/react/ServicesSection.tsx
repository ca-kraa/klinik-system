import { ArrowRight, Droplets, ShieldCheck, Sparkles, Stethoscope, Syringe, Zap } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { PUBLIC_SERVICE_GROUPS } from '../../../lib/publicServices';

const iconFor = (category: string) => {
  const value = category.toLowerCase();
  if (value.includes('konsultasi')) return Stethoscope;
  if (value.includes('bedah') || value.includes('injeksi') || value.includes('vaksin')) return ShieldCheck;
  if (value.includes('facial') || value.includes('peeling')) return Droplets;
  if (value.includes('laser') || value.includes('ipl') || value.includes('pico')) return Zap;
  if (value.includes('microneedling') || value.includes('prp') || value.includes('vital') || value.includes('botox') || value.includes('filler')) return Syringe;
  return Sparkles;
};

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
          <h2 className="mt-1.5 max-w-[520px] text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink sm:text-[26px]">
            {t('services.title')}
          </h2>
        </div>
        <p className="max-w-[460px] text-[12px] leading-relaxed text-muted">{t('services.lead')}</p>
      </div>

      <div className="mt-5 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PUBLIC_SERVICE_GROUPS.map((group, index) => {
          const Icon = iconFor(group.category);
          return (
            <article
              key={group.category}
              data-reveal
              style={{ animationDelay: `${Math.min(index, 5) * 50}ms` }}
              className="hover-lift flex flex-col rounded-md border border-border bg-surface p-4 shadow-hairline"
            >
              <div className="flex items-start gap-3">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
                  aria-hidden="true"
                >
                  <Icon size={16} strokeWidth={1.7} />
                </span>
                <h3 className="mt-1 min-w-0 text-[14px] font-semibold leading-snug text-ink">
                  {group.category}
                </h3>
              </div>

              <ul className="mt-3 flex flex-1 flex-wrap gap-1.5">
                {group.services.map((service) => (
                  <li
                    key={service.id}
                    className="rounded-sm border border-border bg-bg px-2 py-1 text-[11px] leading-snug text-ink"
                  >
                    {service.name}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>

      <div className="mt-5 flex justify-center">
        <a
          href="/booking"
          className="tap inline-flex h-10 items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          {t('services.cta')}
          <ArrowRight size={13} strokeWidth={1.9} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
