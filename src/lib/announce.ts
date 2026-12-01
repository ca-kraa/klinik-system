/** Panggilan antrean lewat suara (Web Speech API), tanpa file audio tambahan. */

export type CallPoint = 'register' | 'dokter' | 'apoteker';

export const CALL_POINTS: Record<CallPoint, { label: string; destination: string }> = {
  register: { label: 'Pendaftaran', destination: 'meja pendaftaran' },
  dokter: { label: 'Ruang konsultasi', destination: 'ruang konsultasi' },
  apoteker: { label: 'Apotek', destination: 'apotek untuk mengambil obat' },
};

/** `DV-001` dibaca “DV 001”, bukan “DV minus nol nol satu”. */
const spokenCode = (code: string): string => code.replace(/-/g, ' ');

export const callScript = (point: CallPoint, code: string): string =>
  `Nomor antrean ${spokenCode(code)}, silakan menuju ${CALL_POINTS[point].destination}.`;

export const canSpeak = (): boolean =>
  typeof window !== 'undefined' && 'speechSynthesis' in window;

export const speak = (text: string): boolean => {
  if (!canSpeak()) return false;

  const synth = window.speechSynthesis;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'id-ID';
  utterance.rate = 0.92;
  utterance.volume = 1;

  const voice = synth.getVoices().find((option) => option.lang.toLowerCase().startsWith('id'));
  if (voice) utterance.voice = voice;

  synth.cancel();
  synth.speak(utterance);
  // Sebagian browser menahan antrean setelah cancel(); resume() aman dipanggil.
  if (synth.paused) synth.resume();
  return true;
};

export const announceCall = (point: CallPoint, code: string): boolean =>
  speak(callScript(point, code));

/** Panggilan ke ruang konsultasi, dipakai tombol Call to Room di halaman Register. */
export const announceCallToRoom = (code: string): boolean => announceCall('dokter', code);
