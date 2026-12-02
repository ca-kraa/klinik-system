/** Panggilan antrean lewat suara (Web Speech API), tanpa file audio tambahan. */

export type CallPoint = 'dokter' | 'apoteker';
export type CallLanguage = 'id' | 'en';

export const CALL_LANGUAGES: Record<CallLanguage, { label: string }> = {
  id: { label: 'Indonesia' },
  en: { label: 'English' },
};

export const CALL_POINTS: Record<CallPoint, { label: string; id: string; en: string }> = {
  dokter: { label: 'Ruang konsultasi', id: 'ruang konsultasi', en: 'consultation room' },
  apoteker: { label: 'Apotek', id: 'apotek untuk mengambil obat', en: 'pharmacy counter' },
};

export const CALL_PREF_KEYS = {
  lang: 'dv_clinic:call-lang',
  voice: 'dv_clinic:call-voice',
  rate: 'dv_clinic:call-rate',
} as const;

export interface CallPreferences {
  lang: CallLanguage;
  voiceURI: string;
  rate: number;
}

/** Preferensi suara panggilan disimpan di localStorage dan dipakai semua tombol panggil. */
export const readCallPreferences = (): CallPreferences => {
  const fallback: CallPreferences = { lang: 'id', voiceURI: 'auto', rate: 1 };
  if (typeof window === 'undefined') return fallback;
  try {
    const lang = window.localStorage.getItem(CALL_PREF_KEYS.lang);
    const voiceURI = window.localStorage.getItem(CALL_PREF_KEYS.voice);
    const rate = Number(window.localStorage.getItem(CALL_PREF_KEYS.rate));
    return {
      lang: lang === 'en' ? 'en' : 'id',
      voiceURI: voiceURI || 'auto',
      rate: Number.isFinite(rate) && rate >= 0.5 && rate <= 1.5 ? rate : 1,
    };
  } catch {
    return fallback;
  }
};

export const saveCallPreferences = (patch: Partial<CallPreferences>): void => {
  if (typeof window === 'undefined') return;
  try {
    if (patch.lang) window.localStorage.setItem(CALL_PREF_KEYS.lang, patch.lang);
    if (patch.voiceURI) window.localStorage.setItem(CALL_PREF_KEYS.voice, patch.voiceURI);
    if (patch.rate !== undefined) window.localStorage.setItem(CALL_PREF_KEYS.rate, String(patch.rate));
  } catch {
    /* localStorage bisa diblokir; preferensi cukup berlaku di sesi ini. */
  }
};

/** `DV-001` dibaca “DV 001”, bukan “DV minus nol nol satu”. */
const spokenCode = (code: string): string => code.replace(/-/g, ' ');

export const callScript = (point: CallPoint, code: string, lang: CallLanguage = 'id'): string =>
  lang === 'en'
    ? `Registration number ${spokenCode(code)}, please proceed to the ${CALL_POINTS[point].en}.`
    : `Nomor pendaftaran ${spokenCode(code)}, silakan menuju ${CALL_POINTS[point].id}.`;

export const canSpeak = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Hanya nama voice yang dikenal perempuan yang boleh dipakai untuk panggilan. */
const FEMALE_HINTS = [
  'gadis',
  'damayanti',
  'andini',
  'siti',
  'female',
  'wanita',
  'perempuan',
  'google bahasa indonesia',
  'google indonesian',
  'zira',
  'samantha',
  'susan',
  'salli',
  'joanna',
  'aria',
  'jenny',
  'michelle',
  'sonia',
  'natasha',
  'eva',
  'tessa',
  'fiona',
  'karen',
  'moira',
  'veena',
  'raveena',
  'linda',
  'heather',
  'catherine',
  'allison',
  'ava',
  'serena',
  'victoria',
  'kathy',
  'alice',
  'amelie',
  'anna',
  'carmit',
  'daria',
  'ellen',
  'ioana',
  'joana',
  'kanya',
  'kyoko',
  'laura',
  'lekha',
  'lesya',
  'luciana',
  'magda',
  'mariska',
  'mei-jia',
  'melina',
  'milena',
  'monica',
  'nora',
  'paulina',
  'sara',
  'sin-ji',
  'ting-ting',
  'yuna',
  'zosia',
  'sabina',
  'emma',
  'olivia',
  'sophie',
  'isabella',
  'shelley',
  'princess',
  'nicky',
];
const MALE_HINTS = [
  'andika',
  'ardi',
  'arif',
  'male',
  'pria',
  'budi',
  'david',
  'daniel',
  'mark',
  'george',
  'alex',
  'fred',
];

export const isMaleVoice = (voice: SpeechSynthesisVoice): boolean => {
  const name = voice.name.toLowerCase();
  // "female" mengandung "male"; jangan sampai voice perempuan ikut tertolak.
  if (name.includes('female')) return false;
  return MALE_HINTS.some((hint) => name.includes(hint));
};

export const isFemaleVoice = (voice: SpeechSynthesisVoice): boolean => {
  const name = voice.name.toLowerCase();
  if (isMaleVoice(voice)) return false;
  return FEMALE_HINTS.some((hint) => name.includes(hint));
};

export const listVoices = (): SpeechSynthesisVoice[] =>
  canSpeak() ? window.speechSynthesis.getVoices() : [];

const NATURAL_HINTS = ['natural', 'neural', 'online', 'google'];

const scoreVoice = (voice: SpeechSynthesisVoice, lang: CallLanguage): number => {
  // Hanya voice perempuan yang dikenal yang dipakai untuk panggilan otomatis.
  if (!isFemaleVoice(voice)) return -1000;
  let score = 50;
  const code = voice.lang.toLowerCase();
  if (code.startsWith(lang)) score += 100;
  else if (code.startsWith('id')) score += 10;
  // Fallback tetap ke voice Inggris, bukan bahasa lain yang kebetulan perempuan.
  else if (code.startsWith('en')) score += 30;
  if (NATURAL_HINTS.some((hint) => voice.name.toLowerCase().includes(hint))) score += 20;
  if (voice.localService === false) score += 10;
  return score;
};

/**
 * Voice perempuan terbaik untuk bahasa panggilan: cocok bahasa diprioritaskan,
 * tetapi suara pria selalu dihindari meski itu satu-satunya voice bahasa tersebut.
 */
export const bestVoice = (
  lang: CallLanguage,
  voices: SpeechSynthesisVoice[] = listVoices(),
): SpeechSynthesisVoice | null => {
  // Panggilan hanya memakai voice Indonesia/Inggris; bahasa lain tidak dipakai.
  const idOrEn = voices.filter((voice) => {
    const code = voice.lang.toLowerCase();
    return code.startsWith('id') || code.startsWith('en');
  });
  const pool = idOrEn.length > 0 ? idOrEn : voices;
  const best = (list: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null =>
    list.slice().sort((a, b) => scoreVoice(b, lang) - scoreVoice(a, lang))[0] ?? null;

  const femaleInPool = pool.filter(isFemaleVoice);
  if (femaleInPool.length > 0) return best(femaleInPool);
  // Tidak ada voice perempuan Indonesia/Inggris: pakai voice perempuan apa pun.
  const femaleAny = voices.filter(isFemaleVoice);
  if (femaleAny.length > 0) return best(femaleAny);
  // Nama voice tak dikenal (mis. "Google Bahasa Indonesia") bukan pria: jangan
  // jatuh ke voice default browser yang bisa saja pria. Hindari voice pria yang jelas.
  const nonMale = pool.filter((voice) => !isMaleVoice(voice));
  if (nonMale.length > 0) return best(nonMale);
  return best(pool);
};

export const femaleIndonesianVoices = (voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] =>
  voices.filter((voice) => isFemaleVoice(voice) && voice.lang.toLowerCase().startsWith('id'));

export interface SpeakOptions {
  lang?: CallLanguage;
  /** `null`/kosong = pilih otomatis voice perempuan terbaik. */
  voiceURI?: string | null;
  /** Kecepatan bicara 0.5–1.5; default 1. */
  rate?: number;
}

export const speak = (text: string, options: SpeakOptions = {}): boolean => {
  if (!canSpeak()) return false;

  const prefs = readCallPreferences();
  const lang = options.lang ?? prefs.lang;
  const voiceURI = options.voiceURI !== undefined ? options.voiceURI : prefs.voiceURI;
  const rate = options.rate ?? prefs.rate;
  const synth = window.speechSynthesis;

  const speakNow = (voices: SpeechSynthesisVoice[]): void => {
    const saved =
      voiceURI && voiceURI !== 'auto'
        ? voices.find((voice) => voice.voiceURI === voiceURI) ?? null
        : null;
    // Preferensi lama bisa berisi voice pria; selalu jatuh ke voice perempuan terbaik.
    const voice = saved && !isMaleVoice(saved) ? saved : bestVoice(lang, voices);
    const female = voice !== null && isFemaleVoice(voice);

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice?.lang || (lang === 'en' ? 'en-US' : 'id-ID');
    utterance.voice = voice ?? null;
    utterance.rate = Math.min(1.5, Math.max(0.5, rate));
    // Voice tak dikenal dinaikkan pitch-nya supaya tetap terdengar perempuan.
    utterance.pitch = female ? 1.04 : 1.18;
    utterance.volume = 1;

    synth.cancel();
    synth.speak(utterance);
    // Sebagian browser menahan antrean setelah cancel(); resume() aman dipanggil.
    if (synth.paused) synth.resume();
  };

  const voices = synth.getVoices();
  if (voices.length > 0) {
    speakNow(voices);
    return true;
  }

  // Chrome memuat daftar voice secara asinkron; tunggu sekali agar tidak jatuh
  // ke voice default yang bisa berjenis pria.
  let spoken = false;
  const onVoices = () => {
    synth.removeEventListener('voiceschanged', onVoices);
    if (spoken) return;
    spoken = true;
    speakNow(synth.getVoices());
  };
  synth.addEventListener('voiceschanged', onVoices);
  window.setTimeout(() => {
    synth.removeEventListener('voiceschanged', onVoices);
    if (spoken) return;
    spoken = true;
    speakNow(synth.getVoices());
  }, 500);
  return true;
};

export const announceCall = (
  point: CallPoint,
  code: string,
  options: SpeakOptions = {},
): boolean => {
  const lang = options.lang ?? readCallPreferences().lang;
  return speak(callScript(point, code, lang), { ...options, lang });
};

/** Beberapa nomor dipanggil dalam satu kalimat, misalnya dari apotek. */
export const announceCallMany = (
  point: CallPoint,
  codes: string[],
  options: SpeakOptions = {},
): boolean => {
  const lang = options.lang ?? readCallPreferences().lang;
  const list = codes.map(spokenCode).join(', ');
  const text =
    lang === 'en'
      ? `Registration number ${list}, please proceed to the ${CALL_POINTS[point].en}.`
      : `Nomor pendaftaran ${list}, silakan menuju ${CALL_POINTS[point].id}.`;
  return speak(text, { ...options, lang });
};

/** Panggilan ke ruang konsultasi, dipakai tombol Call to Room di halaman Register. */
export const announceCallToRoom = (code: string): boolean => announceCall('dokter', code);
