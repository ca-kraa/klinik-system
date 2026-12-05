import id from './locales/id.json';

export type Lang = 'id';

export type TranslationKey = keyof typeof id;

const translate = (key: TranslationKey, vars?: Record<string, string | number>): string => {
  let text: string = id[key];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
};

export const localeOf = (_lang: Lang = 'id'): string => 'id-ID';

export const useI18n = () => ({
  lang: 'id' as Lang,
  t: translate,
});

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
