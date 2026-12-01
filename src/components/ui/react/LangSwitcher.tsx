import { useEffect } from 'react';
import { useStore } from '@nanostores/react';
import { Globe } from 'lucide-react';
import { $lang, $lang as langAtom, LANGS, setLang, type Lang } from '../../../lib/i18n';

export default function LangSwitcher({ className = '' }: { className?: string }) {
  const lang = useStore($lang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const choose = (next: Lang) => {
    if (next === lang) return;
    setLang(next);
    // Muat ulang agar seluruh halaman (termasuk teks .astro) ikut bahasa tersimpan.
    window.location.reload();
  };

  return (
    <div
      className={`inline-flex items-center gap-1 rounded-sm border border-border bg-surface p-0.5 ${className}`}
      role="group"
      aria-label="Language"
    >
      <Globe size={12} strokeWidth={1.8} className="ml-1 text-muted" aria-hidden="true" />
      {LANGS.map((option) => {
        const active = lang === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => choose(option.value as Lang)}
            aria-pressed={active}
            title={option.value === 'id' ? 'Bahasa Indonesia' : 'English'}
            className={`tap rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.04em] focus-visible:ring-2 focus-visible:ring-brand ${
              active ? 'bg-brand text-white' : 'text-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export const currentLang = (): Lang => langAtom.get();
