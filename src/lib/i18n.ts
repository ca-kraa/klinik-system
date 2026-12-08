import { persistentStore } from './store';
import { useHydratedStore } from './useHydrated';
import id from './locales/id.json';
import en from './locales/en.json';

export type Lang = 'id' | 'en';

export type TranslationKey = keyof typeof id;

const dictionaries: Record<Lang, Partial<Record<TranslationKey, string>>> = { id, en };

const decode = (value: string): Lang => (value === 'en' ? 'en' : 'id');

export const $lang = persistentStore<Lang>('dv_clinic:lang', 'id', {
  encode: (value) => value,
  decode,
});

const translate = (
  lang: Lang,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string => {
  let text: string = dictionaries[lang][key] ?? id[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
};

export const localeOf = (lang: Lang = 'id'): string => (lang === 'en' ? 'en-US' : 'id-ID');

export const setLang = (lang: Lang): void => {
  $lang.set(lang);
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
};

/** Terjemahan untuk kode non-React (mis. pustaka ping/toast) memakai bahasa aktif. */
export const translateNow = (
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string => translate($lang.get(), key, vars);

export const useI18n = () => {
  // Bahasa dari localStorage baru dipakai setelah hidrasi agar teks server dan
  // klien pada render pertama sama.
  const lang = useHydratedStore($lang);
  return {
    lang,
    t: (key: TranslationKey, vars?: Record<string, string | number>) =>
      translate(lang, key, vars),
  };
};

export const categoryKey = (
  category: 'Kulit' | 'Kelamin' | 'Estetika' | 'Resep',
): TranslationKey =>
  category === 'Kulit'
    ? 'visit.skin'
    : category === 'Kelamin'
      ? 'visit.private'
      : category === 'Resep'
        ? 'visit.prescription'
        : 'visit.aesthetic';
