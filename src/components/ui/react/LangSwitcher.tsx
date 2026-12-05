import { useStore } from '@nanostores/react';
import { $lang, setLang } from '../../../lib/i18n';

const OPTIONS = [
  { value: 'id', label: 'ID' },
  { value: 'en', label: 'EN' },
] as const;

export default function LangSwitcher() {
  const lang = useStore($lang);

  return (
    <div
      role="group"
      aria-label="Pilih bahasa / Choose language"
      className="inline-flex h-7 items-center gap-0.5 rounded-sm border border-border bg-surface p-0.5"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => setLang(option.value)}
          aria-pressed={lang === option.value}
          className={`h-6 rounded-[2px] px-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] transition-colors focus-visible:ring-2 focus-visible:ring-brand ${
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
