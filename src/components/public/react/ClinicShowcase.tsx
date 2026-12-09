import { ScanFace, ShieldCheck, Sparkles } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

interface ClinicCard {
  key: string;
  title: TranslationKey;
  body: TranslationKey;
  alt: TranslationKey;
  image: string;
  icon: typeof ShieldCheck;
}

const CARDS: ClinicCard[] = [
  {
    key: 'privacy',
    title: 'clinicCard.privacyTitle',
    body: 'clinicCard.privacyBody',
    alt: 'clinicCard.privacyAlt',
    image: '/images/illustration-consult.jpg',
    icon: ShieldCheck,
  },
  {
    key: 'care',
    title: 'clinicCard.careTitle',
    body: 'clinicCard.careBody',
    alt: 'clinicCard.careAlt',
    image: '/images/illustration-clinic.jpg',
    icon: ScanFace,
  },
  {
    key: 'evidence',
    title: 'clinicCard.evidenceTitle',
    body: 'clinicCard.evidenceBody',
    alt: 'clinicCard.evidenceAlt',
    image: '/images/illustration-skincare.jpg',
    icon: Sparkles,
  },
];

export default function ClinicShowcase() {
  const { t } = useI18n();

  return (
    <section data-reveal className="mx-auto w-full max-w-[1200px] px-5 pb-2 pt-8 sm:px-8">
      <div className="grid gap-4 sm:grid-cols-3">
        {CARDS.map((card, index) => {
          const Icon = card.icon;
          return (
            <article
              key={card.key}
              data-reveal
              style={{ animationDelay: `${index * 60}ms` }}
              className="anim-fade-up hover-lift overflow-hidden rounded-md border border-border bg-surface"
            >
              <img
                src={card.image}
                alt={t(card.alt)}
                width={1184}
                height={880}
                loading="lazy"
                className="h-[170px] w-full border-b border-border object-cover sm:h-[150px]"
              />
              <div className="p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                  <Icon size={12} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
                  {t(card.title)}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">{t(card.body)}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
