import { $lang, setLang } from '../../../lib/i18n';
import { useHydratedStore } from '../../../lib/useHydrated';

const OPTIONS = [
  { value: 'id', label: 'ID' },
  { value: 'en', label: 'EN' },
] as const;

export default function LangSwitcher() {
  const lang = useHydratedStore($lang);

  return (
    <div
      role="group"
      aria-label="Pilih bahasa / Choose language"
      className="inline-flex h-9 items-center gap-0.5 rounded-sm border border-border bg-surface p-0.5 sm:h-7"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => setLang(option.value)}
          aria-pressed={lang === option.value}
          className={`h-8 rounded-[2px] px-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors focus-visible:ring-2 focus-visible:ring-brand sm:h-6 sm:px-1.5 sm:text-[10px] ${
            lang === option.value
              ? 'bg-brand text-white'
              : 'text-muted hover:bg-sand hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
