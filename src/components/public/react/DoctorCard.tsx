import { Clock3, DoorOpen, ScanFace, ShieldCheck, Sparkles } from 'lucide-react';
import { DOCTOR } from '../../../stores/seed';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

const SERVICES: { key: TranslationKey; icon: typeof ScanFace }[] = [
  { key: 'doctor.service.skin', icon: ScanFace },
  { key: 'doctor.service.private', icon: ShieldCheck },
  { key: 'doctor.service.aesthetic', icon: Sparkles },
];

export default function DoctorCard() {
  const { t } = useI18n();

  return (
    <section id="dokter" className="mx-auto w-full max-w-[1200px] scroll-mt-24 px-5 pb-4 pt-10 sm:px-8">
      <div className="anim-fade-up rounded-md border border-border bg-surface p-6 shadow-hairline sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <img
              src="/images/doctor.jpg"
              alt={t('doctor.photoAlt')}
              width={880}
              height={1184}
              loading="lazy"
              className="h-20 w-20 shrink-0 rounded-sm border border-border object-cover object-top sm:h-24 sm:w-24"
            />
            <div>
              <h2 className="text-[20px] font-semibold text-ink">{DOCTOR.name}</h2>
              <p className="mt-0.5 text-[13px] text-muted">{t('doctor.title')}</p>
              <p className="mt-2 max-w-[440px] text-[13px] leading-relaxed text-muted">{t('doctor.bio')}</p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-stretch gap-2 sm:flex-col sm:items-end">
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-alt px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink">
              <DoorOpen size={11} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              {DOCTOR.room}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[12px] tabular-nums text-muted">
              <Clock3 size={11} strokeWidth={1.8} aria-hidden="true" />
              {DOCTOR.hours}
            </span>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-5">
          {SERVICES.map((service) => {
            const Icon = service.icon;
            return (
              <span
                key={service.key}
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-bg px-2.5 py-1 text-[12px] text-ink"
              >
                <Icon size={12} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                {t(service.key)}
              </span>
            );
          })}
        </div>
      </div>
    </section>
  );
}
