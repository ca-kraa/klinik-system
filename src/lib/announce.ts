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

/** `DV-001` dibaca “DV 001”, bukan “DV minus nol nol satu”. */
const spokenCode = (code: string): string => code.replace(/-/g, ' ');

export const callScript = (point: CallPoint, code: string, lang: CallLanguage = 'id'): string =>
  lang === 'en'
    ? `Registration number ${spokenCode(code)}, please proceed to the ${CALL_POINTS[point].en}.`
    : `Nomor pendaftaran ${spokenCode(code)}, silakan menuju ${CALL_POINTS[point].id}.`;

export const canSpeak = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Nama voice yang diketahui perempuan; voice tak dikenal tetap dianggap netral. */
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
  return MALE_HINTS.some((hint) => name.includes(hint));
};

export const isFemaleVoice = (voice: SpeechSynthesisVoice): boolean => {
  const name = voice.name.toLowerCase();
  if (MALE_HINTS.some((hint) => name.includes(hint))) return false;
  if (FEMALE_HINTS.some((hint) => name.includes(hint))) return true;
  return true;
};

export const listVoices = (): SpeechSynthesisVoice[] =>
  canSpeak() ? window.speechSynthesis.getVoices() : [];

const NATURAL_HINTS = ['natural', 'neural', 'online', 'google'];

const scoreVoice = (voice: SpeechSynthesisVoice, lang: CallLanguage): number => {
  // Suara pria tidak dipakai untuk panggilan otomatis.
  if (isMaleVoice(voice)) return -1000;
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
  return pool.slice().sort((a, b) => scoreVoice(b, lang) - scoreVoice(a, lang))[0] ?? null;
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

  const { lang = 'id', voiceURI = null, rate = 1 } = options;
  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  const chosen = voiceURI ? voices.find((voice) => voice.voiceURI === voiceURI) ?? null : null;
  const voice = chosen ?? bestVoice(lang, voices);

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice?.lang || (lang === 'en' ? 'en-US' : 'id-ID');
  utterance.voice = voice ?? null;
  utterance.rate = Math.min(1.5, Math.max(0.5, rate));
  utterance.pitch = 1.02;
  utterance.volume = 1;

  synth.cancel();
  synth.speak(utterance);
  // Sebagian browser menahan antrean setelah cancel(); resume() aman dipanggil.
  if (synth.paused) synth.resume();
  return true;
};

export const announceCall = (
  point: CallPoint,
  code: string,
  options: SpeakOptions = {},
): boolean => speak(callScript(point, code, options.lang ?? 'id'), options);

/** Panggilan ke ruang konsultasi, dipakai tombol Call to Room di halaman Register. */
export const announceCallToRoom = (code: string): boolean => announceCall('dokter', code);
