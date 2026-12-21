import { useState } from 'react';
import { ChevronDown, Droplets, ShieldCheck, Sparkles, Stethoscope, Syringe, Zap } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { PUBLIC_SERVICE_GROUPS } from '../../../lib/publicServices';

const VISIBLE_CHIPS = 4;
const VISIBLE_CATEGORIES = 6;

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
  const [expandedChips, setExpandedChips] = useState<Record<string, boolean>>({});
  const [showAllCategories, setShowAllCategories] = useState(false);

  const toggleChips = (category: string) =>
    setExpandedChips((current) => ({ ...current, [category]: !current[category] }));

  const hiddenCategories = Math.max(0, PUBLIC_SERVICE_GROUPS.length - VISIBLE_CATEGORIES);
  const groups = showAllCategories
    ? PUBLIC_SERVICE_GROUPS
    : PUBLIC_SERVICE_GROUPS.slice(0, VISIBLE_CATEGORIES);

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

      <div id="layanan-grid" className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 items-stretch">
        {groups.map((group, index) => {
          const Icon = iconFor(group.category);
          const isOpen = Boolean(expandedChips[group.category]);
          const hiddenChips = Math.max(0, group.services.length - VISIBLE_CHIPS);
          const listId = `service-list-${index}`;
          const list = isOpen ? group.services : group.services.slice(0, VISIBLE_CHIPS);
          const isExtra = index >= VISIBLE_CATEGORIES;
          return (
            // No `data-reveal` here: ScrollReveal scans once on mount, so extra
            // cards mounted on expand would stay at opacity 0 while still
            // reserving grid space. The section itself reveals; extra cards
            // use a self-contained keyframe with fill-mode `both`.
            <article
              key={group.category}
              className={`hover-lift flex h-full flex-col rounded-md border border-border bg-surface p-4 shadow-hairline${
                isExtra ? ' card-fade-in' : ''
              }`}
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

              <ul id={listId} className="mt-3 flex flex-1 flex-wrap content-start gap-1.5">
                {list.map((service) => (
                  <li
                    key={service.id}
                    className="rounded-sm border border-border bg-bg px-2 py-1 text-[11px] leading-snug text-ink"
                  >
                    {service.name}
                  </li>
                ))}
              </ul>

              {hiddenChips > 0 ? (
                <div className="mt-3 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => toggleChips(group.category)}
                    aria-expanded={isOpen}
                    aria-controls={listId}
                    className="tap inline-flex items-center rounded-sm text-[11px] font-medium text-brand underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                  >
                    {isOpen
                      ? t('services.showLess')
                      : t('services.showAll', { count: hiddenChips })}
                  </button>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {hiddenCategories > 0 ? (
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAllCategories((current) => !current)}
            aria-expanded={showAllCategories}
            aria-controls="layanan-grid"
            className="tap inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-[12px] font-medium text-ink shadow-hairline transition-colors duration-200 hover:border-brand hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            {showAllCategories
              ? t('services.showLess')
              : t('services.showAllCategories', { count: hiddenCategories })}
            <ChevronDown
              size={14}
              strokeWidth={1.9}
              aria-hidden="true"
              className={`transition-transform duration-200 ${showAllCategories ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      ) : null}
    </section>
  );
}
