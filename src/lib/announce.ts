/** Panggilan antrean lewat suara (Web Speech API), tanpa file audio tambahan. */

export type CallPoint = 'register' | 'dokter' | 'apoteker';
export type CallLanguage = 'id' | 'en';

export const CALL_LANGUAGES: Record<CallLanguage, { label: string }> = {
  id: { label: 'Indonesia' },
  en: { label: 'English' },
};

export const CALL_POINTS: Record<CallPoint, { label: string; id: string; en: string }> = {
  register: { label: 'Pendaftaran', id: 'meja pendaftaran', en: 'registration desk' },
  dokter: { label: 'Ruang konsultasi', id: 'ruang konsultasi', en: 'consultation room' },
  apoteker: { label: 'Apotek', id: 'apotek untuk mengambil obat', en: 'pharmacy counter' },
};

/** `DV-001` dibaca “DV 001”, bukan “DV minus nol nol satu”. */
const spokenCode = (code: string): string => code.replace(/-/g, ' ');

export const callScript = (point: CallPoint, code: string, lang: CallLanguage = 'id'): string =>
  lang === 'en'
    ? `Queue number ${spokenCode(code)}, please proceed to the ${CALL_POINTS[point].en}.`
    : `Nomor antrean ${spokenCode(code)}, silakan menuju ${CALL_POINTS[point].id}.`;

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

export const isFemaleVoice = (voice: SpeechSynthesisVoice): boolean => {
  const name = voice.name.toLowerCase();
  if (FEMALE_HINTS.some((hint) => name.includes(hint))) return true;
  if (MALE_HINTS.some((hint) => name.includes(hint))) return false;
  return true;
};

export const listVoices = (): SpeechSynthesisVoice[] =>
  canSpeak() ? window.speechSynthesis.getVoices() : [];

const NATURAL_HINTS = ['natural', 'neural', 'online', 'google'];

const scoreVoice = (voice: SpeechSynthesisVoice, lang: CallLanguage): number => {
  let score = 0;
  if (voice.lang.toLowerCase().startsWith(lang)) score += 100;
  else if (voice.lang.toLowerCase().startsWith('id')) score += 10;
  if (NATURAL_HINTS.some((hint) => voice.name.toLowerCase().includes(hint))) score += 20;
  if (voice.localService === false) score += 10;
  if (isFemaleVoice(voice)) score += 25;
  return score;
};

/**
 * Voice terbaik untuk bahasa panggilan: cocok bahasa dulu, baru perempuan/natural.
 * Voice perempuan bersuara Inggris tidak dipakai untuk teks Indonesia.
 */
export const bestVoice = (
  lang: CallLanguage,
  voices: SpeechSynthesisVoice[] = listVoices(),
): SpeechSynthesisVoice | null =>
  voices.slice().sort((a, b) => scoreVoice(b, lang) - scoreVoice(a, lang))[0] ?? null;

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
